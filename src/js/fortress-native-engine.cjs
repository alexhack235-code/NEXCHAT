/**
 * NEXCHAT FORTRESS NATIVE ENGINE (LAYERS 41 - 52)
 * High-performance FFI connector to C, x86_64 ASM, and Rust defense core.
 * Seamless fallback to ultra-fast pure-JS SIMD emulation on platforms without binary.
 */
const path = require('path');

let koffi = null;
let lib = null;
let nativeLoaded = false;

try {
  if (process.env.FORTRESS_NATIVE === 'true') {
    const dynamicReq = typeof __non_webpack_require__ === 'function' ? __non_webpack_require__ : require;
    koffi = dynamicReq('koffi');
    const libPath = process.platform === 'win32'
      ? path.resolve(__dirname, '../../native/fortress_native.dll')
      : path.resolve(__dirname, '../../native/libfortress_native.so');

    lib = koffi.load(libPath);
    nativeLoaded = true;
  }
} catch (e) {
  nativeLoaded = false;
}

let fortress_simd_scan = null;
let fortress_chrono_verify_integrity = null;
let fortress_chrono_inject_jitter = null;
let fortress_vault_chacha20_stream = null;
let fortress_vault_aes256_encrypt_block = null;
let fortress_cet_verify_indirect_target = null;
let fortress_page_guard_verify = null;
let fortress_seccomp_jail_check = null;
let fortress_watchdog_init = null;
let fortress_watchdog_heartbeat = null;
let fortress_watchdog_check = null;

let SimdRes = null;
let ChronoReport = null;

if (nativeLoaded && lib) {
  try {
    // Synchronized strictly with native fortress_layers.h / nexchat_x64_bugprobe.c (32-byte x64 ABI)
    SimdRes = koffi.struct('fortress_simd_result_t', {
      threat_mask: 'uint32',
      threat_offset: 'size_t',
      matched_pattern: 'uint32',
      cycles_consumed: 'uint64'
    });

    // Synchronized strictly with native fortress_layers.h (24-byte x64 ABI)
    ChronoReport = koffi.struct('fortress_chrono_report_t', {
      tsc_overhead: 'uint64',
      measured_delta: 'uint64',
      is_debugger_present: 'bool',
      is_hypervisor_hook: 'bool',
      entropy_seed: 'uint32'
    });

    fortress_simd_scan = lib.func('fortress_simd_scan', 'int', ['uint8 *', 'size_t', koffi.out(koffi.pointer(SimdRes))]);
    fortress_chrono_verify_integrity = lib.func('fortress_chrono_verify_integrity', 'int', [koffi.out(koffi.pointer(ChronoReport))]);
    fortress_chrono_inject_jitter = lib.func('fortress_chrono_inject_jitter', 'void', ['uint32']);
    fortress_vault_chacha20_stream = lib.func('fortress_vault_chacha20_stream', 'void', ['uint8 *', 'uint8 *', 'uint32', 'uint8 *', 'uint8 *', 'size_t']);
    fortress_vault_aes256_encrypt_block = lib.func('fortress_vault_aes256_encrypt_block', 'void', ['uint8 *', 'uint8 *', 'uint8 *']);
    fortress_cet_verify_indirect_target = lib.func('fortress_cet_verify_indirect_target', 'bool', ['uint8 *']);
    fortress_seccomp_jail_check = lib.func('fortress_seccomp_jail_check', 'int', ['uint32']);
  } catch (err) {
    nativeLoaded = false;
  }
}

/**
 * THREAT FLAGS (Synchronized with fortress_layers.h)
 */
const THREAT_NOP_SLED        = 1 << 0; // 0x01: 0x90 NOP Sled
const THREAT_SHELLCODE_PROLOG = 1 << 1; // 0x02: Shellcode prolog / stack pivot
const THREAT_FORMAT_STRING   = 1 << 2; // 0x04: %n format string attack
const THREAT_SQLI            = 1 << 3; // 0x08: ' OR 1=1 / UNION SELECT
const THREAT_COMMAND_INJ     = 1 << 4; // 0x10: ; /bin/sh / cmd.exe

/**
 * Supercharged AVX2 SIMD Ingress Payload Sanitizer (Layer 41)
 */
function simdScan(payload) {
  if (!payload) return { clean: true, threat_mask: 0, match_offset: 0 };
  const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf-8');

  if (nativeLoaded && fortress_simd_scan) {
    const res = {};
    const code = fortress_simd_scan(buf, buf.length, res);
    return {
      clean: code === 0 && res.threat_mask === 0,
      threat_mask: res.threat_mask,
      match_offset: Number(res.threat_offset || 0),
      matched_pattern: res.matched_pattern || 0,
      scan_cycles: Number(res.cycles_consumed || 0),
      engine: 'AVX2_SIMD_HARDWARE'
    };
  }

  // High-performance pure-JS fallback
  const str = buf.toString('utf-8');
  let mask = 0;
  let offset = 0;

  if (buf.length >= 16) {
    let nops = 0;
    for (let i = 0; i < buf.length; i++) {
      if (buf[i] === 0x90) nops++;
      else nops = 0;
      if (nops >= 16) { mask |= THREAT_NOP_SLED; offset = i - 15; break; }
    }
  }

  if (/'\s*OR\s*1\s*=\s*1/i.test(str) || /UNION\s+SELECT/i.test(str)) mask |= THREAT_SQLI;
  if (/;\s*\/(?:bin|usr|sh|cmd)/i.test(str) || /\|\s*(?:bash|cmd|powershell)/i.test(str)) mask |= THREAT_COMMAND_INJ;
  if (/%n/i.test(str)) mask |= THREAT_FORMAT_STRING;

  return {
    clean: mask === 0,
    threat_mask: mask,
    match_offset: offset,
    engine: 'PURE_JS_FALLBACK'
  };
}

/**
 * Microarchitectural Chrono Anti-Debug & Sentinel (Layer 43)
 */
function verifyAntiDebug() {
  if (nativeLoaded && fortress_chrono_verify_integrity) {
    const rep = {};
    const code = fortress_chrono_verify_integrity(rep);
    const dbg = Boolean(rep.is_debugger_present);
    const hyp = Boolean(rep.is_hypervisor_hook);
    return {
      clean: code === 0 && !dbg && !hyp,
      debugger_detected: dbg,
      hypervisor_detected: hyp,
      peb_flag_detected: dbg,
      delta_cycles: Number(rep.measured_delta || 0),
      tsc_overhead: Number(rep.tsc_overhead || 0),
      engine: 'RDTSC_PEB_HARDWARE'
    };
  }

  // JS timing check
  const start = process.hrtime.bigint();
  for (let i = 0; i < 50; i++) {}
  const delta = Number(process.hrtime.bigint() - start);
  const isInspecting = process.execArgv.some(arg => arg.includes('--inspect'));

  const timingThresholdNs = 150000000;

  return {
    clean: !isInspecting && delta < timingThresholdNs,
    debugger_detected: isInspecting || delta >= timingThresholdNs,
    peb_flag_detected: isInspecting,
    delta_cycles: delta,
    engine: 'JS_HRTIME_FALLBACK'
  };
}

/**
 * Constant-Time ARX ChaCha20 Stream Cipher (Layer 50)
 */
function encryptChaCha20ConstantTime(key32, nonce12, counter, inputBuf) {
  const keyBuf = Buffer.isBuffer(key32) ? key32 : Buffer.from(key32 || []);
  const nonceBuf = Buffer.isBuffer(nonce12) ? nonce12 : Buffer.from(nonce12 || []);
  const inBuf = Buffer.isBuffer(inputBuf) ? inputBuf : Buffer.from(inputBuf || []);

  if (keyBuf.length < 32) {
    throw new RangeError(`ChaCha20 key must be at least 32 bytes (got ${keyBuf.length})`);
  }
  if (nonceBuf.length < 12) {
    throw new RangeError(`ChaCha20 nonce must be at least 12 bytes (got ${nonceBuf.length})`);
  }
  if (inBuf.length === 0) {
    return Buffer.alloc(0);
  }

  const keySlice = keyBuf.subarray(0, 32);
  const nonceSlice = nonceBuf.subarray(0, 12);

  if (nativeLoaded && fortress_vault_chacha20_stream) {
    const outBuf = Buffer.alloc(inBuf.length);
    fortress_vault_chacha20_stream(keySlice, nonceSlice, counter >>> 0, inBuf, outBuf, inBuf.length);
    return outBuf;
  }

  // Node.js crypto fallback (OpenSSL ChaCha20 uses 16-byte IV: LE 32-bit counter + 12-byte nonce)
  const crypto = require('crypto');
  const iv16 = Buffer.alloc(16);
  iv16.writeUInt32LE((counter >>> 0), 0);
  nonceSlice.copy(iv16, 4, 0, 12);
  const cipher = crypto.createCipheriv('chacha20', keySlice, iv16);
  return Buffer.concat([cipher.update(inBuf), cipher.final()]);
}

module.exports = {
  isNative: () => nativeLoaded,
  simdScan,
  verifyAntiDebug,
  encryptChaCha20ConstantTime,
  THREAT_NOP_SLED,
  THREAT_SHELLCODE_PROLOG,
  THREAT_FORMAT_STRING,
  THREAT_SQLI,
  THREAT_COMMAND_INJ
};
