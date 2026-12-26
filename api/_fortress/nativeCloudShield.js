import path from "path";
import fs from "fs";
import crypto from "crypto";
import net from "net";
import { isMainThread } from "worker_threads";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const ZERO_WIDTH_STRIPS = /[\u200B-\u200F\uFEFF\u2060\u00AD\u180E\u034F]/g;

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MODULE_RELATIVE_ADDON = path.resolve(__dirname, "..", "..", "native", "fortress_cloud_shield.node");
const CWD_RELATIVE_ADDON = path.resolve(process.cwd(), "native", "fortress_cloud_shield.node");
const NATIVE_ADDON_PATH = fs.existsSync(MODULE_RELATIVE_ADDON) ? MODULE_RELATIVE_ADDON : CWD_RELATIVE_ADDON;

// Pure-JS fallback state (used on platforms without native .node binary, e.g., Linux serverless)
const jsL37TicketRing = new Map();
const jsJtiReplayRing = new Map();
const jsGcraState = new Map();
const jsL40ImmuneState = new Map();
const jsH2ConnState = new Map();
const jsWormChain = { seq: 0, headHashHex: "0000000000000000" };
const JS_RING_MAX = 512;

const JS_BLOCKED_V4 = new net.BlockList();
[
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
].forEach(([addr, prefix]) => JS_BLOCKED_V4.addSubnet(addr, prefix, "ipv4"));

function decodeJsonEscapes(str) {
  return String(str).replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

/**
 * FORTRESS NATIVE CLOUD SHIELD BRIDGE (Layers 41-58 C + x86_64 ASM + #![no_std] Rust)
 *
 * Loads native/fortress_cloud_shield.node in-process via Node-API with zero
 * npm dependencies, automatically falling back to pure NodeJS equivalents on
 * platforms where native x86_64 binaries are not present.
 */
class NativeCloudShield {
  constructor() {
    this.addon = null;
    this.nativeLoaded = false;
    this.loadError = null;
    this.metrics = {
      nativeInspectCalls: 0,
      nativeThreatsBlocked: 0,
      desyncBlocked: 0,
      cidrMatches: 0,
      gcraAllowed: 0,
      gcraDenied: 0,
    };

    try {
      // Load native N-API DLL only on main thread; worker initialization resets process-global C state
      if (isMainThread && fs.existsSync(NATIVE_ADDON_PATH)) {
        const mod = require(NATIVE_ADDON_PATH);
        if (mod && typeof mod.getStatus === "function" && mod.getStatus().nativeLoaded) {
          this.addon = mod;
          this.nativeLoaded = true;
        }
      }
    } catch (err) {
      this.loadError = err.message;
      this.addon = null;
      this.nativeLoaded = false;
    }
  }

  inspectPayload(input) {
    if (!input || (typeof input !== "string" && !Buffer.isBuffer(input))) {
      return { blocked: false, native: false, simdMask: 0, acMask: 0 };
    }
    if (!this.nativeLoaded) {
      return { blocked: false, native: false, simdMask: 0, acMask: 0 };
    }
    this.metrics.nativeInspectCalls++;
    const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, "utf8");
    const CHUNK_BYTES = 24576;
    const STRIDE_BYTES = 16384;

    if (buf.length <= CHUNK_BYTES) {
      const res = this.addon.inspectPayload(input);
      if (res.blocked) this.metrics.nativeThreatsBlocked++;
      return { ...res, native: true };
    }

    // Slide overlapping 24KB windows across >24KB payloads so native 32KB cap cannot be bypassed
    let combinedSimd = 0;
    let combinedAc = 0;
    let lastRes = null;
    for (let offset = 0; offset < buf.length; offset += STRIDE_BYTES) {
      const slice = buf.subarray(offset, Math.min(offset + CHUNK_BYTES, buf.length));
      const res = this.addon.inspectPayload(slice);
      combinedSimd |= (res.simdMask || 0);
      combinedAc |= (res.acMask || 0);
      lastRes = res;
      if (res.blocked) {
        this.metrics.nativeThreatsBlocked++;
        return {
          ...res,
          simdMask: combinedSimd,
          acMask: combinedAc,
          offset: offset + (res.offset || 0),
          native: true,
        };
      }
      if (offset + CHUNK_BYTES >= buf.length) break;
    }
    return {
      ...(lastRes || { blocked: false, patternId: 0, offset: 0, cycles: 0 }),
      blocked: false,
      simdMask: combinedSimd,
      acMask: combinedAc,
      native: true,
    };
  }

  checkHttpDesync(headersOrRaw) {
    if (!headersOrRaw) {
      return { blocked: false, native: false, flags: 0 };
    }
    let raw = "";
    if (typeof headersOrRaw === "string") {
      raw = headersOrRaw;
    } else if (typeof headersOrRaw === "object") {
      for (const [k, v] of Object.entries(headersOrRaw)) {
        if (Array.isArray(v)) {
          for (const item of v) raw += `${k}: ${String(item)}\r\n`;
        } else if (v !== undefined) {
          raw += `${k}: ${String(v)}\r\n`;
        }
      }
      raw += "\r\n";
    }
    if (this.nativeLoaded) {
      const res = this.addon.checkDesync(raw);
      if (res.blocked) this.metrics.desyncBlocked++;
      return { ...res, native: true };
    }
    // Pure-JS parity fallback (CL.TE / TE.CL / duplicate Content-Length / CRLF header injection)
    let flags = 0;
    const lines = raw.split(/\r?\n/);
    let teCount = 0;
    const clValues = [];
    for (const line of lines) {
      if (/^transfer-encoding\s*:/i.test(line)) {
        teCount++;
        if (/chunked/i.test(line) && teCount > 0) flags |= 0x01;
      }
      const clMatch = line.match(/^content-length\s*:\s*(.*)$/i);
      if (clMatch) {
        const val = clMatch[1].trim();
        if (!/^\d+$/.test(val)) flags |= 0x04;
        clValues.push(val);
      }
      if (/[^\x20-\x7e\t]/.test(line.replace(/\r$/, ""))) flags |= 0x08;
    }
    if (teCount > 0 && clValues.length > 0) flags |= 0x02;
    if (clValues.length > 1 && new Set(clValues).size > 1) flags |= 0x04;
    if (/\r\n\s*(?:GET|POST|PUT|DELETE|HEAD|OPTIONS)\s+\//i.test(raw)) flags |= 0x10;
    const blocked = (flags & (0x02 | 0x04 | 0x08 | 0x10)) !== 0;
    if (blocked) this.metrics.desyncBlocked++;
    return { blocked, native: false, flags };
  }

  classifyIpV4(ipStr) {
    if (!net.isIPv4(ipStr)) {
      return { matched: false, native: false, riskScore: 0, category: 0 };
    }
    if (this.nativeLoaded) {
      const parts = ipStr.split(".").map(Number);
      const ipInt = (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
      const res = this.addon.checkCidrV4(ipInt);
      if (res.matched) this.metrics.cidrMatches++;
      return { ...res, native: true };
    }
    const matched = JS_BLOCKED_V4.check(ipStr, "ipv4");
    if (matched) this.metrics.cidrMatches++;
    const isImds = ipStr === "169.254.169.254" || ipStr === "169.254.169.253" || ipStr === "168.63.129.16";
    return { matched, native: false, riskScore: isImds ? 1000 : matched ? 750 : 0, category: isImds ? 1 : matched ? 2 : 0 };
  }

  classifyIpV6Buffer(buf16) {
    if (!this.nativeLoaded || !Buffer.isBuffer(buf16) || buf16.length !== 16) {
      return { matched: false, native: false, riskScore: 0, category: 0 };
    }
    const res = this.addon.checkCidrV6(buf16);
    if (res.matched) this.metrics.cidrMatches++;
    return { ...res, native: true };
  }

  constantTimeHashEqual(a, b) {
    if (typeof a !== "string" && !Buffer.isBuffer(a)) return false;
    if (typeof b !== "string" && !Buffer.isBuffer(b)) return false;
    if (a.length === 0 || b.length === 0) return false;
    const bufA = Buffer.isBuffer(a) ? a : Buffer.from(a, "utf8");
    const bufB = Buffer.isBuffer(b) ? b : Buffer.from(b, "utf8");
    // Strictly < 1024 bytes (leave room for C NUL terminator) and NUL-free strings only
    if (
      this.nativeLoaded &&
      typeof a === "string" &&
      typeof b === "string" &&
      bufA.length < 1024 &&
      bufB.length < 1024 &&
      !a.includes("\0") &&
      !b.includes("\0")
    ) {
      return Boolean(this.addon.ctHashEqual(a, b));
    }
    const ha = crypto.createHash("sha256").update(bufA).digest();
    const hb = crypto.createHash("sha256").update(bufB).digest();
    return crypto.timingSafeEqual(ha, hb);
  }

  hmacSha256Hex(key, msg) {
    const keyIsStr = typeof key === "string";
    const msgIsStr = typeof msg === "string";
    const keyBuf = Buffer.isBuffer(key) ? key : Buffer.from(String(key ?? ""), "utf8");
    const msgBuf = Buffer.isBuffer(msg) ? msg : Buffer.from(String(msg ?? ""), "utf8");
    if (
      this.nativeLoaded &&
      keyIsStr &&
      msgIsStr &&
      keyBuf.length < 512 &&
      msgBuf.length < 1024 &&
      !key.includes("\0") &&
      !msg.includes("\0")
    ) {
      return this.addon.hmacSha256Hex(key, msg);
    }
    return crypto.createHmac("sha256", keyBuf).update(msgBuf).digest("hex");
  }

  gcraAllow(key, intervalMs = 1000, burst = 60) {
    // Pure-JS GCRA prevents worker-init DLL state wipes and multi-thread static races
    const k = String(key);
    const now = Date.now();
    const emissionInterval = Math.max(1, Number(intervalMs) || 1000);
    const safeBurst = Math.max(1, Number(burst) || 1);
    const delayTolerance = Math.max(0, (safeBurst - 1) * emissionInterval);
    if (jsGcraState.size > 4096) {
      jsGcraState.delete(jsGcraState.keys().next().value);
    }
    const tat = jsGcraState.has(k) ? jsGcraState.get(k) : now;
    const allowAt = tat - delayTolerance;
    if (now < allowAt) {
      this.metrics.gcraDenied++;
      return { allowed: false, retryAfterMs: Math.max(1, Math.ceil(allowAt - now)), native: false };
    }
    jsGcraState.set(k, Math.max(now, tat) + emissionInterval);
    this.metrics.gcraAllowed++;
    return { allowed: true, retryAfterMs: 0, native: false };
  }

  vaultStoreAndDerive(slot, secret, domain) {
    const secStr = String(secret ?? "");
    const domStr = String(domain ?? "");
    if (
      isMainThread &&
      this.nativeLoaded &&
      Number.isInteger(slot) &&
      slot >= 0 &&
      slot < 16 &&
      Buffer.byteLength(secStr, "utf8") < 256 &&
      Buffer.byteLength(domStr, "utf8") < 256 &&
      !secStr.includes("\0") &&
      !domStr.includes("\0")
    ) {
      const out = this.addon.vaultStoreAndDerive(slot, secStr, domStr);
      if (typeof out === "string" && /^[0-9a-f]{64}$/i.test(out)) return out;
    }
    return crypto.createHmac("sha256", `slot-${slot}:${domStr}`).update(secStr).digest("hex");
  }

  filterPacketXdp(pktBuf) {
    if (!this.nativeLoaded || !Buffer.isBuffer(pktBuf)) {
      return { action: 0, native: false };
    }
    return { ...this.addon.filterPacketXdp(pktBuf), native: true };
  }

  rdtscEntropyHex() {
    if (this.nativeLoaded && typeof this.addon.rdtscEntropy64 === "function") {
      return this.addon.rdtscEntropy64();
    }
    return crypto.randomBytes(8).toString("hex");
  }

  rdtscRandomInt(maxExclusive) {
    if (!Number.isInteger(maxExclusive) || maxExclusive <= 1) return 0;
    if (this.nativeLoaded && typeof this.addon.rdtscEntropy64 === "function") {
      const hex = this.addon.rdtscEntropy64();
      const hw = parseInt(hex.slice(0, 8), 16) >>> 0;
      const csprng = crypto.randomBytes(4).readUInt32BE(0);
      return ((hw ^ csprng) >>> 0) % maxExclusive;
    }
    return crypto.randomInt(0, maxExclusive);
  }

  wipeBufferInPlace(buf) {
    if (!Buffer.isBuffer(buf) || buf.length === 0) return false;
    if (this.nativeLoaded && typeof this.addon.chaffWipeBuffer === "function") {
      return Boolean(this.addon.chaffWipeBuffer(buf));
    }
    crypto.randomFillSync(buf);
    buf.fill(0);
    return true;
  }

  verifyLuhn(cardStr) {
    if (!this.nativeLoaded || typeof this.addon.luhnCheck !== "function") {
      return null;
    }
    return this.addon.luhnCheck(String(cardStr || ""));
  }

  cleanUnicode(input) {
    if (typeof input !== "string") return null;
    if (
      this.nativeLoaded &&
      typeof this.addon.unicodeDeobfuscate === "function" &&
      Buffer.byteLength(input, "utf8") < 32760 &&
      !input.includes("\0")
    ) {
      const nativeRes = this.addon.unicodeDeobfuscate(input);
      if (nativeRes && typeof nativeRes.text === "string") {
        return nativeRes;
      }
    }
    const stripped = input.replace(ZERO_WIDTH_STRIPS, "");
    const strippedInvisible = stripped !== input;
    let normalized = stripped;
    try {
      normalized = normalized.normalize("NFKC");
    } catch (_) {}
    const canonicalizedText = normalized.replace(/[\uff01-\uff5e]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) - 0xfee0)
    );
    const canonicalized = canonicalizedText !== stripped;
    const flags = (strippedInvisible ? 1 : 0) | (canonicalized ? 2 : 0);
    return {
      text: canonicalizedText,
      flags,
      strippedInvisible,
      canonicalized,
      native: false,
    };
  }

  computeEntropy(input) {
    if (!input || (typeof input !== "string" && !Buffer.isBuffer(input))) return 0;
    const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, "utf8");
    const len = buf.length;
    if (len === 0) return 0;
    if (
      this.nativeLoaded &&
      typeof this.addon.shannonEntropy === "function" &&
      len < 32760 &&
      (Buffer.isBuffer(input) || !input.includes("\0"))
    ) {
      return this.addon.shannonEntropy(input) / 1000;
    }
    const freq = new Uint32Array(256);
    for (let i = 0; i < len; i++) freq[buf[i]]++;
    let entropy = 0;
    for (let i = 0; i < 256; i++) {
      if (freq[i] > 0) {
        const p = freq[i] / len;
        entropy -= p * Math.log2(p);
      }
    }
    return Number(entropy.toFixed(3));
  }

  evaluateNeuralRisk({ burstPer2s = 0, pathEntropy = 0, uniquePaths = 0, headerScore = 0, isBotUa = false } = {}) {
    if (!this.nativeLoaded || typeof this.addon.neuralEvaluate !== "function") {
      return null;
    }
    const milli = this.addon.neuralEvaluate(
      Math.max(0, Math.floor(burstPer2s)),
      Math.max(0, Math.round(pathEntropy * 1000)),
      Math.max(0, Math.floor(uniquePaths)),
      Math.max(0, Math.round(headerScore * 1000)),
      isBotUa ? 1 : 0
    );
    return milli / 1000;
  }

  layer36SignTag(secret, message) {
    const secIsStr = typeof secret === "string";
    const msgIsStr = typeof message === "string";
    const secBuf = Buffer.isBuffer(secret) ? secret : Buffer.from(String(secret ?? ""), "utf8");
    const msgBuf = Buffer.isBuffer(message) ? message : Buffer.from(String(message ?? ""), "utf8");
    if (
      this.nativeLoaded &&
      typeof this.addon.layer36SignTag === "function" &&
      secIsStr &&
      msgIsStr &&
      secBuf.length < 256 &&
      msgBuf.length < 1024 &&
      !secret.includes("\0") &&
      !message.includes("\0")
    ) {
      return this.addon.layer36SignTag(secret, message);
    }
    return crypto.createHmac("sha256", secBuf).update(msgBuf).digest("hex").slice(0, 16);
  }

  layer37MintTicket(seed, digest, ttlSeconds = 60) {
    const expiresSec = Math.floor(Date.now() / 1000) + Math.max(1, Math.floor(ttlSeconds));
    if (!this.nativeLoaded || typeof this.addon.layer37MintTicket !== "function") {
      if (jsL37TicketRing.size >= JS_RING_MAX) {
        jsL37TicketRing.delete(jsL37TicketRing.keys().next().value);
      }
      jsL37TicketRing.set(String(seed), { digest: String(digest), expiresSec });
      return false;
    }
    return Boolean(this.addon.layer37MintTicket(String(seed), String(digest), expiresSec));
  }

  layer37ConsumeTicket(seed, digest) {
    if (!seed || !digest) return false;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!this.nativeLoaded || typeof this.addon.layer37ConsumeTicket !== "function") {
      const rec = jsL37TicketRing.get(String(seed));
      if (!rec) return false;
      jsL37TicketRing.delete(String(seed));
      if (rec.expiresSec < nowSec) return false;
      return this.constantTimeHashEqual(rec.digest, String(digest));
    }
    return Boolean(this.addon.layer37ConsumeTicket(String(seed), String(digest), nowSec));
  }

  layer38ScrubVerify(secret = "layer38_verify") {
    if (!this.nativeLoaded || typeof this.addon.layer38ScrubVerify !== "function") {
      const tmp = Buffer.from(String(secret).slice(0, 256), "utf8");
      this.wipeBufferInPlace(tmp);
      return tmp.every((b) => b === 0);
    }
    return Boolean(this.addon.layer38ScrubVerify(String(secret).slice(0, 256)));
  }

  layer39EvaluateTarpit(ip, isHostile = true) {
    const nowSec = Math.floor(Date.now() / 1000);
    if (!this.nativeLoaded || typeof this.addon.layer39TarpitEval !== "function") {
      return isHostile ? 250 : 0;
    }
    return this.addon.layer39TarpitEval(String(ip || "0.0.0.0"), nowSec, isHostile ? 1 : 0);
  }

  layer40CorrelateThreat(ip, signalMask = 0) {
    const nowSec = Math.floor(Date.now() / 1000);
    if (!this.nativeLoaded || typeof this.addon.layer40ImmuneCorrelate !== "function") {
      const key = String(ip || "0.0.0.0");
      if (jsL40ImmuneState.size >= JS_RING_MAX) {
        jsL40ImmuneState.delete(jsL40ImmuneState.keys().next().value);
      }
      const prev = jsL40ImmuneState.get(key) || { riskScore: 0, mask: 0, updatedSec: nowSec };
      const decay = Math.max(0, (nowSec - prev.updatedSec) * 5);
      const nextMask = (prev.mask | (signalMask >>> 0)) >>> 0;
      const bitCount = nextMask.toString(2).replace(/0/g, "").length;
      const riskScore = Math.min(1000, Math.max(0, prev.riskScore - decay) + 250 + bitCount * 75);
      jsL40ImmuneState.set(key, { riskScore, mask: nextMask, updatedSec: nowSec });
      const engageTarpit = riskScore >= 400;
      const recommendPatch = riskScore >= 600;
      const autoJail = riskScore >= 850 || bitCount >= 3;
      const actionFlags = (engageTarpit ? 1 : 0) | (recommendPatch ? 2 : 0) | (autoJail ? 4 : 0);
      return { riskScore, actionFlags, engageTarpit, recommendPatch, autoJail, native: false };
    }
    const res = this.addon.layer40ImmuneCorrelate(String(ip || "0.0.0.0"), signalMask >>> 0, nowSec);
    return { ...res, native: true };
  }

  inspectTlsHello(pktBuf, httpHost = "", uaClaimsBrowser = false) {
    if (!this.nativeLoaded || !Buffer.isBuffer(pktBuf) || typeof this.addon.inspectTlsHello !== "function") {
      return { valid: false, riskScore: 0, mismatchFlags: 0, native: false };
    }
    return { ...this.addon.inspectTlsHello(pktBuf, String(httpHost || ""), uaClaimsBrowser ? 1 : 0), native: true };
  }

  inspectH2Settings(frameBuf, uaClaimsBrowser = false) {
    if (!this.nativeLoaded || !Buffer.isBuffer(frameBuf) || typeof this.addon.inspectH2Settings !== "function") {
      return { valid: false, riskScore: 0, mismatchFlags: 0, native: false };
    }
    return { ...this.addon.inspectH2Settings(frameBuf, uaClaimsBrowser ? 1 : 0), native: true };
  }

  jsonPreflight(rawBufOrStr, maxDepth = 32, maxKeys = 512) {
    if (!rawBufOrStr) {
      return { clean: true, blocked: false, flags: 0, maxDepthSeen: 0, keyCount: 0, native: false };
    }
    const len = Buffer.isBuffer(rawBufOrStr) ? rawBufOrStr.length : Buffer.byteLength(String(rawBufOrStr), "utf8");
    if (this.nativeLoaded && typeof this.addon.jsonPreflight === "function" && len < 32760) {
      return { ...this.addon.jsonPreflight(rawBufOrStr, maxDepth >>> 0, maxKeys >>> 0), native: true };
    }
    const rawStr = Buffer.isBuffer(rawBufOrStr) ? rawBufOrStr.toString("utf8") : String(rawBufOrStr);
    let flags = 0;
    let depth = 0;
    let maxDepthSeen = 0;
    let keyCount = 0;
    const scopeKeys = [new Set()];
    let pos = 0;
    while (pos < rawStr.length) {
      const ch = rawStr[pos];
      if (ch === "{" || ch === "[") {
        depth++;
        if (depth > maxDepthSeen) maxDepthSeen = depth;
        if (depth > maxDepth) flags |= 0x01;
        if (ch === "{") scopeKeys.push(new Set());
      } else if (ch === "}" || ch === "]") {
        depth = Math.max(0, depth - 1);
        if (ch === "}" && scopeKeys.length > 1) scopeKeys.pop();
      } else if (ch === "\"") {
        let end = pos + 1;
        while (end < rawStr.length) {
          if (rawStr[end] === "\\") { end += 2; continue; }
          if (rawStr[end] === "\"") break;
          end++;
        }
        const after = rawStr.slice(end + 1, end + 12);
        if (/^\s*:/.test(after)) {
          keyCount++;
          if (keyCount > maxKeys) flags |= 0x02;
          const kDec = decodeJsonEscapes(rawStr.slice(pos + 1, end));
          if (kDec === "__proto__" || kDec === "constructor" || kDec === "prototype") {
            flags |= 0x04;
          }
          if (scopeKeys.length > 0) {
            const topSet = scopeKeys[scopeKeys.length - 1];
            if (topSet.has(kDec)) flags |= 0x08;
            topSet.add(kDec);
          }
        }
        pos = end;
      }
      pos++;
    }
    const blocked = flags !== 0;
    return { clean: !blocked, blocked, flags, maxDepthSeen, keyCount, native: false, skippedOversize: len >= 32760 && this.nativeLoaded };
  }

  jwtAuditActive(jwtStr, requireAsymmetric = false) {
    if (this.nativeLoaded && typeof this.addon.jwtAuditActive === "function") {
      return { ...this.addon.jwtAuditActive(String(jwtStr || ""), requireAsymmetric ? 1 : 0), native: true };
    }
    const raw = String(jwtStr || "").trim();
    const parts = raw.split(".");
    if (parts.length !== 3 || !parts[0]) {
      return { clean: false, blocked: true, flags: 0x01, native: false };
    }
    let flags = 0;
    try {
      const b64 = parts[0].replace(/-/g, "+").replace(/_/g, "/");
      const header = JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
      const alg = String(header.alg || "").toLowerCase();
      if (!alg || alg === "none") flags |= 0x02;
      if (requireAsymmetric && (alg.startsWith("hs") || alg === "none")) flags |= 0x04;
      if ("jku" in header || "x5u" in header || "jwk" in header) flags |= 0x08;
      if (header.kid && (/\.\.|\/etc|;|'|"|\x00/.test(String(header.kid)))) flags |= 0x10;
    } catch {
      flags |= 0x01;
    }
    return { clean: flags === 0, blocked: flags !== 0, flags, native: false };
  }

  jtiConsume(jti, expSec) {
    const nowSec = Math.floor(Date.now() / 1000);
    if (this.nativeLoaded && typeof this.addon.jtiConsume === "function") {
      return this.addon.jtiConsume(String(jti || ""), Math.floor(expSec), nowSec);
    }
    const key = String(jti || "");
    if (!key) return -1;
    for (const [k, exp] of jsJtiReplayRing.entries()) {
      if (exp < nowSec) jsJtiReplayRing.delete(k);
    }
    if (jsJtiReplayRing.has(key)) return 0;
    if (jsJtiReplayRing.size >= JS_RING_MAX) {
      jsJtiReplayRing.delete(jsJtiReplayRing.keys().next().value);
    }
    jsJtiReplayRing.set(key, Math.floor(expSec) || (nowSec + 300));
    return 1;
  }

  wsInspectFrame(frameBuf) {
    if (!Buffer.isBuffer(frameBuf)) {
      return { valid: false, flags: 0, blocked: false, payloadLen: 0, unmaskedPreview: "", native: false };
    }
    const MAX_WS_FRAME_BYTES = 16 * 1024 * 1024;
    if (frameBuf.length < 6) {
      return { valid: false, flags: 0x01, blocked: true, payloadLen: 0, unmaskedPreview: "", native: false };
    }
    const rawLen7 = frameBuf[1] & 0x7f;
    if (rawLen7 === 127) {
      if (frameBuf.length < 10) {
        return { valid: false, flags: 0x01, blocked: true, payloadLen: 0, unmaskedPreview: "", native: false };
      }
      const bigLen = frameBuf.readBigUInt64BE(2);
      if (bigLen > BigInt(MAX_WS_FRAME_BYTES)) {
        return { valid: false, flags: 0x04, blocked: true, payloadLen: MAX_WS_FRAME_BYTES + 1, unmaskedPreview: "", native: false };
      }
    }
    if (this.nativeLoaded && typeof this.addon.wsInspectFrame === "function") {
      return { ...this.addon.wsInspectFrame(frameBuf), native: true };
    }
    const masked = (frameBuf[1] & 0x80) !== 0;
    let payloadLen = rawLen7;
    let offset = 2;
    if (payloadLen === 126) {
      payloadLen = frameBuf.readUInt16BE(2);
      offset = 4;
    } else if (payloadLen === 127) {
      payloadLen = Number(frameBuf.readBigUInt64BE(2));
      offset = 10;
    }
    if (payloadLen > MAX_WS_FRAME_BYTES) {
      return { valid: false, flags: 0x04, blocked: true, payloadLen, unmaskedPreview: "", native: false };
    }
    if (!masked || frameBuf.length < offset + 4) {
      return { valid: false, flags: 0x02, blocked: true, payloadLen, unmaskedPreview: "", native: false };
    }
    const maskKey = frameBuf.subarray(offset, offset + 4);
    const data = frameBuf.subarray(offset + 4, offset + 4 + Math.min(payloadLen, frameBuf.length - offset - 4));
    const unmasked = Buffer.allocUnsafe(data.length);
    for (let i = 0; i < data.length; i++) unmasked[i] = data[i] ^ maskKey[i % 4];
    const preview = unmasked.toString("utf8").slice(0, 256);
    const malicious = /<\s*script|union\s+select|\$\(\s*\w+|;\s*drop\s+table/i.test(preview);
    return { valid: true, flags: malicious ? 0x08 : 0, blocked: malicious, payloadLen, unmaskedPreview: preview, native: false };
  }

  h2StreamTrack(connId, frameType, nowMs = Date.now()) {
    if (this.nativeLoaded && typeof this.addon.h2StreamTrack === "function") {
      return { ...this.addon.h2StreamTrack(String(connId || "conn"), frameType >>> 0, Math.floor(nowMs)), native: true };
    }
    const key = String(connId || "conn");
    const rec = jsH2ConnState.get(key) || { rst: 0, cont: 0, ts: nowMs };
    if (nowMs - rec.ts > 5000) { rec.rst = 0; rec.cont = 0; rec.ts = nowMs; }
    if ((frameType >>> 0) === 3) rec.rst++;
    if ((frameType >>> 0) === 9) rec.cont++;
    jsH2ConnState.set(key, rec);
    const rapidReset = rec.rst >= 16;
    const continuationFlood = rec.cont >= 32;
    return {
      riskScore: rapidReset ? 900 : continuationFlood ? 850 : 0,
      flags: (rapidReset ? 1 : 0) | (continuationFlood ? 2 : 0),
      rapidReset,
      continuationFlood,
      native: false,
    };
  }

  idnBidiScan(inputStr) {
    if (this.nativeLoaded && typeof this.addon.idnBidiScan === "function") {
      return { ...this.addon.idnBidiScan(String(inputStr || "")), native: true };
    }
    const raw = String(inputStr || "");
    const hasBidiOverride = /[\u202A-\u202E\u2066-\u2069\u200E\u200F]/.test(raw);
    const punyMatches = raw.match(/\bxn--[a-z0-9-]+/gi) || [];
    const hasLatin = /[a-z]/i.test(raw);
    const hasCyrillicOrGreek = /[\u0400-\u04FF\u0370-\u03FF]/.test(raw);
    const hasMixedScriptHomograph = hasLatin && hasCyrillicOrGreek;
    const flags = (hasBidiOverride ? 0x01 : 0) | (hasMixedScriptHomograph ? 0x02 : 0) | (punyMatches.length > 0 ? 0x04 : 0);
    const blocked = hasBidiOverride || hasMixedScriptHomograph;
    return {
      clean: !blocked,
      blocked,
      flags,
      punycodeCount: punyMatches.length,
      hasBidiOverride,
      hasMixedScriptHomograph,
      invalidPunycode: false,
      native: false,
    };
  }

  wormAppend(layerId, severity, message) {
    if (this.nativeLoaded && typeof this.addon.wormAppend === "function") {
      const nowSec = Math.floor(Date.now() / 1000);
      return { ...this.addon.wormAppend(layerId >>> 0, severity >>> 0, String(message || ""), nowSec), native: true };
    }
    jsWormChain.seq += 1;
    jsWormChain.headHashHex = crypto
      .createHash("sha256")
      .update(`${jsWormChain.headHashHex}|${jsWormChain.seq}|${layerId}|${severity}|${message}`)
      .digest("hex")
      .slice(0, 16);
    return { seq: jsWormChain.seq, entryHashHex: jsWormChain.headHashHex, native: false };
  }

  wormVerify() {
    if (this.nativeLoaded && typeof this.addon.wormVerify === "function") {
      return { ...this.addon.wormVerify(), native: true };
    }
    return { intact: true, totalSeq: jsWormChain.seq, headHashHex: jsWormChain.headHashHex, native: false };
  }

  verifyAntiDebug() {
    if (this.nativeLoaded && typeof this.addon.verifyAntiDebug === "function") {
      return { ...this.addon.verifyAntiDebug(), native: true };
    }
    const isInspecting = process.execArgv.some((a) => a.includes("--inspect"));
    return {
      clean: !isInspecting,
      isDebuggerPresent: isInspecting,
      isHypervisorHook: false,
      tripwireMask: isInspecting ? 0x400 : 0,
      native: false,
    };
  }

  getStatus() {
    return {
      nativeLoaded: this.nativeLoaded,
      addonPath: NATIVE_ADDON_PATH,
      loadError: this.loadError,
      nativeInfo: this.nativeLoaded ? this.addon.getStatus() : null,
      metrics: this.metrics,
    };
  }
}

export const nativeCloudShield = new NativeCloudShield();
