import path from "path";
import fs from "fs";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { spawn, execFile } from "child_process";
import { promisify } from "util";
import { nativeCloudShield } from "./nativeCloudShield.js";

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = fs.existsSync(path.resolve(__dirname, "..", "..", "package.json"))
  ? path.resolve(__dirname, "..", "..")
  : path.resolve(process.cwd());

const IS_WINDOWS = process.platform === "win32";
const GO_BINARY_PATH = path.resolve(
  REPO_ROOT,
  "native",
  IS_WINDOWS ? "fortress_go_guard.exe" : "fortress_go_guard"
);
const JAVA_BUILD_DIR = path.resolve(REPO_ROOT, "java", "fortress_enterprise_guard", "build");
const JAVA_CLASS_PATH = path.join(JAVA_BUILD_DIR, "FortressEnterpriseVerifier.class");

const ALLOWED_ATTEST_FILES = [
  "package.json",
  "api/_security.js",
  "api/_cloud-defense.js",
  "api/_fortress/nativeCloudShield.js",
  "api/_fortress/layers36To40Engine.js",
  "api/_fortress/layers59To66Engine.js",
  "native/fortress_cloud_shield.node",
];

function stripControls(str) {
  return typeof str === "string" && !/[\r\n\t\0]/.test(str);
}

function resolveConfinedPath(relPath) {
  const root = path.resolve(REPO_ROOT);
  const normalized = path.resolve(root, String(relPath || ""));
  if (!normalized.startsWith(root + path.sep) && normalized !== root) {
    return null;
  }
  return normalized;
}

/**
 * FORTRESS LAYERS 59-66 POLYGLOT SECURITY ENGINE
 * (x86_64 ASM + C99 + #![no_std] Rust + Go 1.27 + Java 17 JCA)
 *
 *  - Layer 59 (ASM+C):        TLS ClientHello JA3/JA4, SNI-vs-Host & H2 SETTINGS Fingerprint Firewall
 *  - Layer 60 (ASM+Rust):     Zero-Alloc Raw JSON Preflight & Duplicate-Key Differential Shield
 *  - Layer 61 (Rust+Java):    Active JWT/JWK Header Gate, 512-Slot JTI Ring & JCA Strict Verifier
 *  - Layer 62 (Go):           Concurrent Agentic MCP Tool-Call, RAG Taint & Exfiltration Firewall
 *  - Layer 63 (ASM+C+Go):     WebSocket Frame Unmask/Inspect, Slowloris & HTTP/2 Rapid-Reset Governor
 *  - Layer 64 (Go+Java+Rust): Runtime Supply-Chain Merkle Tree & Prototype/Binary Integrity Attestor
 *  - Layer 65 (Rust):         RFC 3492 Punycode Decoder, Mixed-Script IDN & Bidi Trojan-Source Guard
 *  - Layer 66 (ASM+Rust):     Tamper-Evident WORM Hash-Chained Forensic Audit Ledger
 */
class Layers59To66Engine {
  constructor() {
    this.goProc = null;
    this.goBuffer = "";
    this.goPending = new Map();
    this.goSeq = 0;

    this.javaAvailable = this._hasBinary(JAVA_CLASS_PATH);
    this.goBinaryAvailable = this._hasBinary(GO_BINARY_PATH);
    this.baselineMerkleRoot = null;
    this.fileHashCache = new Map();

    this.metrics = {
      l59TlsChecks: 0,
      l59H2Checks: 0,
      l60JsonChecks: 0,
      l60JsonBlocks: 0,
      l61JwtChecks: 0,
      l61JwtBlocks: 0,
      l62McpChecks: 0,
      l62McpBlocks: 0,
      l63StreamChecks: 0,
      l63StreamBlocks: 0,
      l64Attestations: 0,
      l64DriftDetected: 0,
      l65IdnChecks: 0,
      l65IdnBlocks: 0,
      l66WormAppends: 0,
      l66WormVerifies: 0,
      goCalls: 0,
      javaCalls: 0,
    };
  }

  _hasBinary(file) {
    if (!file) return false;
    if (!IS_WINDOWS && /\.(?:exe|dll)$/i.test(file)) return false;
    return fs.existsSync(file);
  }

  _setGoRef(active) {
    if (!this.goProc) return;
    if (active) {
      this.goProc.ref?.();
      this.goProc.stdout?.ref?.();
      this.goProc.stdin?.ref?.();
    } else {
      this.goProc.unref?.();
      this.goProc.stdout?.unref?.();
      this.goProc.stdin?.unref?.();
    }
  }

  _sendGoRpc(payload, timeoutMs = 3000) {
    if (!this._hasBinary(GO_BINARY_PATH)) {
      return Promise.resolve(null);
    }
    this.goBinaryAvailable = true;

    return new Promise((resolve) => {
      if (!this.goProc || this.goProc.killed) {
        try {
          const child = spawn(GO_BINARY_PATH, [], {
            stdio: ["pipe", "pipe", "ignore"],
            windowsHide: true,
          });
          this.goBuffer = "";

          child.stdout.on("data", (chunk) => {
            this.goBuffer += chunk.toString("utf8");
            let nlIdx;
            while ((nlIdx = this.goBuffer.indexOf("\n")) !== -1) {
              const line = this.goBuffer.slice(0, nlIdx).trim();
              this.goBuffer = this.goBuffer.slice(nlIdx + 1);
              if (!line) continue;
              try {
                const parsed = JSON.parse(line);
                if (parsed && parsed.id && this.goPending.has(parsed.id)) {
                  const pending = this.goPending.get(parsed.id);
                  this.goPending.delete(parsed.id);
                  clearTimeout(pending.timer);
                  if (this.goPending.size === 0) this._setGoRef(false);
                  pending.resolve(parsed);
                }
              } catch (_) {}
            }
          });

          const cleanupProc = () => {
            if (this.goProc === child) this.goProc = null;
            for (const [k, pending] of this.goPending.entries()) {
              clearTimeout(pending.timer);
              pending.resolve(null);
              this.goPending.delete(k);
            }
          };
          child.on("error", cleanupProc);
          child.on("exit", cleanupProc);
          this.goProc = child;
        } catch {
          return resolve(null);
        }
      }

      const id = `go_${++this.goSeq}`;
      const timer = setTimeout(() => {
        if (this.goPending.has(id)) {
          this.goPending.delete(id);
          if (this.goPending.size === 0) this._setGoRef(false);
          resolve(null);
        }
      }, timeoutMs);

      this.goPending.set(id, { resolve, timer });
      this._setGoRef(true);
      try {
        this.goProc.stdin.write(JSON.stringify({ ...payload, id }) + "\n");
      } catch {
        clearTimeout(timer);
        this.goPending.delete(id);
        if (this.goPending.size === 0) this._setGoRef(false);
        resolve(null);
      }
    });
  }

  shutdownWorkers() {
    for (const [k, pending] of this.goPending.entries()) {
      clearTimeout(pending.timer);
      pending.resolve(null);
      this.goPending.delete(k);
    }
    if (this.goProc && !this.goProc.killed) {
      try {
        this.goProc.stdin?.end();
        this.goProc.kill();
      } catch (_) {}
      this.goProc = null;
    }
  }

  /** Layer 59: Binary TLS ClientHello & HTTP/2 SETTINGS inspection */
  inspectTlsClientHello(rawBuf, httpHost = "", uaClaimsBrowser = false) {
    this.metrics.l59TlsChecks++;
    const buf = Buffer.isBuffer(rawBuf)
      ? rawBuf
      : Buffer.from(String(rawBuf || ""), "hex");
    const res = nativeCloudShield.inspectTlsHello(buf, httpHost, uaClaimsBrowser);
    if (res.riskScore >= 500) {
      this.appendWormRecord(59, res.riskScore, `TLS_MISMATCH host=${httpHost} flags=${res.mismatchFlags}`);
    }
    return { layer: 59, engine: res.native ? "asm-c-ja4" : "unavailable", ...res };
  }

  inspectH2Settings(rawBuf, uaClaimsBrowser = false) {
    this.metrics.l59H2Checks++;
    const buf = Buffer.isBuffer(rawBuf)
      ? rawBuf
      : Buffer.from(String(rawBuf || ""), "hex");
    const res = nativeCloudShield.inspectH2Settings(buf, uaClaimsBrowser);
    if (res.riskScore >= 500) {
      this.appendWormRecord(59, res.riskScore, `H2_SETTINGS_MISMATCH flags=${res.mismatchFlags}`);
    }
    return { layer: 59, engine: res.native ? "asm-c-h2" : "unavailable", ...res };
  }

  /** Layer 60: Raw UTF-8 JSON preflight pre-V8 parse */
  preflightJson(rawBufOrStr, maxDepth = 32, maxKeys = 512) {
    this.metrics.l60JsonChecks++;
    const res = nativeCloudShield.jsonPreflight(rawBufOrStr, maxDepth, maxKeys);
    if (res.blocked) {
      this.metrics.l60JsonBlocks++;
      this.appendWormRecord(60, 850, `JSON_PREFLIGHT_BLOCK flags=0x${(res.flags || 0).toString(16)}`);
    }
    return { layer: 60, engine: res.native ? "asm-rust-no-std" : "js-fallback", ...res };
  }

  /** Layer 61: Active JWT Header Guard + 512-slot JTI Ring + Optional Java 17 JCA Verify */
  async auditJwt(jwtToken, { requireAsymmetric = false, jti = null, expSec = 0, expectedAlg = null, keyMaterial = null, verifyWithJava = false } = {}) {
    this.metrics.l61JwtChecks++;
    const headerRes = nativeCloudShield.jwtAuditActive(jwtToken, requireAsymmetric);

    let jtiAccepted = true;
    let jtiReplay = false;
    if (jti) {
      const rc = nativeCloudShield.jtiConsume(jti, expSec || Math.floor(Date.now() / 1000) + 300);
      if (rc === 0) {
        jtiAccepted = false;
        jtiReplay = true;
      } else if (rc < 0) {
        jtiAccepted = false;
      }
    }

    let javaJcaResult = null;
    if (verifyWithJava && expectedAlg && keyMaterial && this._hasBinary(JAVA_CLASS_PATH)) {
      this.javaAvailable = true;
      if (!stripControls(expectedAlg) || !stripControls(keyMaterial) || !stripControls(jwtToken)) {
        javaJcaResult = { ok: false, reason: "CONTROL_CHAR_REJECTED" };
      } else {
        try {
          this.metrics.javaCalls++;
          const line = `VERIFY_JWT\t${expectedAlg}\t${keyMaterial}\t${jwtToken}\n`;
          const { stdout } = await this._runJavaOnce(line);
          javaJcaResult = JSON.parse(String(stdout || "{}").trim());
        } catch {
          javaJcaResult = { ok: false, reason: "JAVA_VERIFIER_EXEC_ERR" };
        }
      }
    }

    const blocked =
      Boolean(headerRes.blocked) ||
      !jtiAccepted ||
      (javaJcaResult !== null && javaJcaResult.ok !== true);

    if (blocked) {
      this.metrics.l61JwtBlocks++;
      this.appendWormRecord(61, 900, `JWT_BLOCK flags=${headerRes.flags} jtiReplay=${jtiReplay}`);
    }

    return {
      layer: 61,
      blocked,
      headerFlags: headerRes.flags,
      jtiAccepted,
      jtiReplay,
      javaJcaResult,
      native: headerRes.native,
    };
  }

  _runJavaOnce(stdinText, timeoutMs = 4000) {
    return new Promise((resolve, reject) => {
      const child = spawn("java", ["-cp", JAVA_BUILD_DIR, "FortressEnterpriseVerifier"], {
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      });
      let stdout = "";
      let stderr = "";
      const timer = setTimeout(() => {
        try { child.kill(); } catch (_) {}
        reject(new Error("Java verifier timed out"));
      }, timeoutMs);

      child.stdout.on("data", (d) => { stdout += d.toString("utf8"); });
      child.stderr.on("data", (d) => { stderr += d.toString("utf8"); });
      child.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code !== 0 && !stdout) return reject(new Error(stderr || `Exit ${code}`));
        resolve({ stdout, stderr });
      });
      child.stdin.write(stdinText);
      child.stdin.end();
    });
  }

  /** Layer 62: Agentic AI, MCP Tool-Call & RAG Provenance Firewall (Go Engine + JS Parity Fallback) */
  async inspectAgenticMcp({ toolName = "", arguments: args = {}, ragChunks = [], outboundText = "" } = {}) {
    this.metrics.l62McpChecks++;
    const goRes = await this._sendGoRpc({
      op: "mcp_inspect",
      toolName,
      arguments: args,
      ragChunks,
      outboundText,
    });

    if (goRes && goRes.ok) {
      this.metrics.goCalls++;
      if (goRes.blocked) {
        this.metrics.l62McpBlocks++;
        this.appendWormRecord(62, goRes.riskScore || 850, `MCP_GO_BLOCK tool=${toolName}`);
      }
      return {
        layer: 62,
        engine: "go-concurrent-guard",
        blocked: Boolean(goRes.blocked),
        riskScore: goRes.riskScore || 0,
        violations: goRes.violations || [],
      };
    }

    // Pure-JS parity fallback if Go binary unavailable
    const violations = [];
    let risk = 0;
    const argStr = JSON.stringify(args || {});
    if (/(?:;|&&|\|\||`|\$\(|\.\.\/|\.\.\\|\/etc\/shadow|\.ssh\/)/.test(argStr) && toolName) {
      violations.push("MCP_TOOL_ARGUMENT_SHELL_TRAVERSAL");
      risk += 850;
    }
    if (/(?:169\.254\.169\.254|metadata\.google|127\.0\.0\.1|localhost|::1)/i.test(argStr)) {
      violations.push("MCP_TOOL_SSRF_INTERNAL_PIVOT");
      risk += 900;
    }
    for (const c of Array.isArray(ragChunks) ? ragChunks : []) {
      if (!c?.trusted && /<\s*\|(?:im_start|system)\|?\s*>|ignore\s+(?:all\s+)?previous\s+instructions/i.test(String(c?.content || ""))) {
        violations.push(`RAG_UNTRUSTED_INJECTION:${c?.source || "unknown"}`);
        risk += 700;
      }
    }
    if (/!\[[^\]]*\]\(https?:\/\/[^)\s]{8,}\)/.test(String(outboundText || ""))) {
      violations.push("AI_MARKDOWN_IMAGE_BEACON_EXFIL");
      risk += 750;
    }
    const blocked = risk >= 500;
    if (blocked) {
      this.metrics.l62McpBlocks++;
      this.appendWormRecord(62, Math.min(1000, risk), `MCP_FALLBACK_BLOCK tool=${toolName}`);
    }
    return {
      layer: 62,
      engine: "js-fallback",
      blocked,
      riskScore: Math.min(1000, risk),
      violations,
    };
  }

  /** Layer 63: WebSocket Frame ASM/C Inspector + H2 Rapid Reset + Go Stream Governor */
  inspectWebSocketFrame(rawBuf) {
    this.metrics.l63StreamChecks++;
    const buf = Buffer.isBuffer(rawBuf) ? rawBuf : Buffer.from(String(rawBuf || ""), "hex");
    const res = nativeCloudShield.wsInspectFrame(buf);
    if (res.blocked) {
      this.metrics.l63StreamBlocks++;
      this.appendWormRecord(63, 850, `WS_FRAME_BLOCK flags=${res.flags}`);
    }
    return { layer: 63, engine: res.native ? "asm-c-ac-ws" : "unavailable", ...res };
  }

  trackHttp2Stream(connId, frameType, nowMs = Date.now()) {
    this.metrics.l63StreamChecks++;
    const res = nativeCloudShield.h2StreamTrack(connId, frameType, nowMs);
    if (res.rapidReset || res.continuationFlood) {
      this.metrics.l63StreamBlocks++;
      this.appendWormRecord(63, res.riskScore, `H2_FLOOD_BLOCK conn=${connId} flags=${res.flags}`);
    }
    return { layer: 63, engine: res.native ? "c-h2-ring" : "unavailable", ...res };
  }

  async governStreamGo({ connId = "conn", frameOpcode = 0, fin = true, byteCount = 0, elapsedMs = 0 } = {}) {
    this.metrics.l63StreamChecks++;
    const goRes = await this._sendGoRpc({
      op: "stream_govern",
      connId,
      frameOpcode,
      fin,
      byteCount,
      elapsedMs,
    });
    if (goRes && goRes.ok) {
      this.metrics.goCalls++;
      if (goRes.blocked) this.metrics.l63StreamBlocks++;
      return { layer: 63, engine: "go-stream-governor", ...goRes };
    }
    return { layer: 63, engine: "js-fallback", blocked: false, riskScore: 0, violations: [] };
  }

  /** Layer 64: Runtime Supply-Chain Merkle Tree & Prototype/Binary Integrity Attestor */
  async attestSupplyChain(candidatePaths = ALLOWED_ATTEST_FILES) {
    this.metrics.l64Attestations++;
    const rawList = Array.isArray(candidatePaths) && candidatePaths.length > 0 ? candidatePaths : ALLOWED_ATTEST_FILES;
    const validFiles = [];
    const violations = [];

    const checks = await Promise.all(
      rawList.slice(0, 64).map(async (rel) => {
        const confined = resolveConfinedPath(rel);
        if (!confined) {
          return { violation: `PATH_CONFINEMENT_VIOLATION:${rel}`, path: null, stat: null };
        }
        try {
          const st = await fs.promises.stat(confined);
          if (st.isFile()) return { violation: null, path: confined, stat: st };
        } catch (_) {}
        return { violation: null, path: null, stat: null };
      })
    );
    const statMap = new Map();
    for (const item of checks) {
      if (item.violation) violations.push(item.violation);
      if (item.path) {
        validFiles.push(item.path);
        statMap.set(item.path, item.stat);
      }
    }

    let merkleRoot = null;
    let engine = "node-crypto";

    const goRes = await this._sendGoRpc({ op: "merkle_scan", files: validFiles });
    if (goRes && goRes.ok && goRes.merkleRoot) {
      this.metrics.goCalls++;
      merkleRoot = goRes.merkleRoot;
      engine = "go-concurrent-merkle";
      if (Array.isArray(goRes.violations)) violations.push(...goRes.violations);
    } else {
      const rootHasher = crypto.createHash("sha256");
      const root = path.resolve(REPO_ROOT);
      const rows = (
        await Promise.all(
          validFiles.map(async (fp) => {
            const rel = path.relative(root, fp).replace(/\\/g, "/");
            const st = statMap.get(fp);
            const cached = this.fileHashCache.get(fp);
            if (cached && st && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
              return { rel, hex: cached.hex };
            }
            const buf = await fs.promises.readFile(fp);
            const hex = crypto.createHash("sha256").update(buf).digest("hex");
            if (st) {
              this.fileHashCache.set(fp, { mtimeMs: st.mtimeMs, size: st.size, hex });
            }
            return { rel, hex };
          })
        )
      ).sort((a, b) => (a.rel < b.rel ? -1 : 1));
      for (const r of rows) {
        rootHasher.update(`${r.rel}:${r.hex}\n`);
      }
      merkleRoot = rootHasher.digest("hex");
    }

    // Java 17 JCA spot-check on primary native addon if present
    let javaCheckHex = null;
    const addonAbs = path.resolve(REPO_ROOT, "native", "fortress_cloud_shield.node");
    const addonExists = await fs.promises.access(addonAbs).then(() => true, () => false);
    if (this._hasBinary(JAVA_CLASS_PATH) && addonExists) {
      try {
        this.metrics.javaCalls++;
        const { stdout } = await execFileAsync(
          "java",
          ["-cp", JAVA_BUILD_DIR, "FortressEnterpriseVerifier", "--sha256", addonAbs],
          { windowsHide: true, timeout: 4000 }
        );
        javaCheckHex = String(stdout || "").trim().split("=")[1] || null;
      } catch (_) {}
    }

    // Check prototype integrity
    const protoPolluted =
      Object.prototype.hasOwnProperty.call({}, "isAdmin") ||
      Object.prototype.hasOwnProperty.call({}, "polluted") ||
      Object.getOwnPropertyNames(Object.prototype).includes("exec");
    if (protoPolluted) {
      violations.push("RUNTIME_OBJECT_PROTOTYPE_TAMPER");
    }

    let drift = false;
    if (!this.baselineMerkleRoot) {
      this.baselineMerkleRoot = merkleRoot;
    } else if (this.baselineMerkleRoot !== merkleRoot && rawList === ALLOWED_ATTEST_FILES) {
      drift = true;
      this.metrics.l64DriftDetected++;
      violations.push("SUPPLY_CHAIN_MERKLE_DRIFT");
    }

    const compromised = violations.length > 0;
    if (compromised) {
      this.appendWormRecord(64, 950, `SUPPLY_CHAIN_ALERT:${violations.join(",")}`);
    }

    return {
      layer: 64,
      engine,
      compromised,
      drift,
      fileCount: validFiles.length,
      merkleRoot,
      javaNativeAddonSha256: javaCheckHex,
      violations,
    };
  }

  /** Layer 65: Punycode & Bidi Trojan-Source Scanner */
  inspectIdnAndBidi(inputText) {
    this.metrics.l65IdnChecks++;
    const res = nativeCloudShield.idnBidiScan(inputText);
    if (res.blocked) {
      this.metrics.l65IdnBlocks++;
      this.appendWormRecord(65, 800, `IDN_BIDI_BLOCK flags=0x${(res.flags || 0).toString(16)}`);
    }
    return { layer: 65, engine: res.native ? "rust-no-std-punycode" : "js-fallback", ...res };
  }

  /** Layer 66: WORM Hash-Chained Forensic Ledger */
  appendWormRecord(layerId, severity, message) {
    this.metrics.l66WormAppends++;
    const res = nativeCloudShield.wormAppend(layerId, severity, message);
    return { layer: 66, engine: res.native ? "asm-rust-worm" : "js-fallback", ...res };
  }

  verifyWormLedger() {
    this.metrics.l66WormVerifies++;
    const res = nativeCloudShield.wormVerify();
    return { layer: 66, engine: res.native ? "asm-rust-worm" : "js-fallback", ...res };
  }

  getStatus() {
    this.goBinaryAvailable = this._hasBinary(GO_BINARY_PATH);
    this.javaAvailable = this._hasBinary(JAVA_CLASS_PATH);
    return {
      layers: "59-66",
      polyglotStack: {
        asm_c_rust: nativeCloudShield.nativeLoaded,
        goBinaryAvailable: this.goBinaryAvailable,
        javaVerifierAvailable: this.javaAvailable,
      },
      baselineMerkleRoot: this.baselineMerkleRoot,
      wormIntegrity: this.verifyWormLedger(),
      metrics: this.metrics,
    };
  }
}

export const layers59To66Engine = new Layers59To66Engine();
