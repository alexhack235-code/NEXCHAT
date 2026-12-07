/**
 * NEXCHAT NATIVE x64 HOST & LOW-LEVEL DIAGNOSTIC HARNESS
 * Compiled with Clang + CodeView PDB symbols specifically for x64dbg inspection.
 *
 * Inspects in low-level x86_64 machine code:
 *  1. PEB / TEB / Anti-Debug / RDTSC cycle baseline
 *  2. Dynamic loading of fortress_native.dll (32 exports) + nexium_core.dll (9 Rust exports)
 *  3. High-frequency CPU cycle timing (__rdtsc + QPC) for SIMD, ChaCha20, Kyber NTT, Rust AI ops
 *  4. Fixed container allocation & unused-slack / W^X VirtualAlloc / ProcessHeap inspection
 *  5. Web UI dist/ payload size audit (chat.html, chat.css, chat.js, src/js)
 *
 * Flags:
 *   --audit     Run all diagnostics and exit cleanly (default if no UI flag)
 *   --launch    Also spawn 64-bit dist-desktop\NEXCHAT.exe desktop host
 *   --pause     Wait for Enter before exiting
 *   --nopause   Never wait even when debugger is attached
 */

#include <stddef.h>
#include <stdint.h>
#include <stdbool.h>

#if !defined(__cplusplus)
#define NOINLINE __attribute__((noinline))
#endif

/* Required by MSVC/Clang Win64 x86_64 codegen whenever floating-point is used without CRT */
int _fltused = 0;

/* =========================================================================
   Minimal Win32 x64 API Declarations (Zero external CRT dependencies)
   ========================================================================= */
typedef void* HANDLE;
typedef void* HMODULE;
typedef const char* LPCSTR;
typedef char* LPSTR;
typedef unsigned long DWORD;
typedef int BOOL;
typedef size_t SIZE_T;

typedef struct {
    DWORD dwLowDateTime;
    DWORD dwHighDateTime;
} FILETIME;

typedef struct {
    DWORD dwFileAttributes;
    FILETIME ftCreationTime;
    FILETIME ftLastAccessTime;
    FILETIME ftLastWriteTime;
    DWORD nFileSizeHigh;
    DWORD nFileSizeLow;
    DWORD dwReserved0;
    DWORD dwReserved1;
    char cFileName[260];
    char cAlternateFileName[14];
} WIN32_FIND_DATAA;

typedef struct {
    DWORD cb;
    LPCSTR lpReserved;
    LPCSTR lpDesktop;
    LPCSTR lpTitle;
    DWORD dwX;
    DWORD dwY;
    DWORD dwXSize;
    DWORD dwYSize;
    DWORD dwXCountChars;
    DWORD dwYCountChars;
    DWORD dwFillAttribute;
    DWORD dwFlags;
    uint16_t wShowWindow;
    uint16_t cbReserved2;
    uint8_t* lpReserved2;
    HANDLE hStdInput;
    HANDLE hStdOutput;
    HANDLE hStdError;
} STARTUPINFOA;

typedef struct {
    HANDLE hProcess;
    HANDLE hThread;
    DWORD dwProcessId;
    DWORD dwThreadId;
} PROCESS_INFORMATION;

__declspec(dllimport) HANDLE __stdcall GetStdHandle(DWORD nStdHandle);
__declspec(dllimport) BOOL __stdcall WriteFile(HANDLE hFile, const void* lpBuffer, DWORD nNumberOfBytesToWrite, DWORD* lpNumberOfBytesWritten, void* lpOverlapped);
__declspec(dllimport) BOOL __stdcall ReadFile(HANDLE hFile, void* lpBuffer, DWORD nNumberOfBytesToRead, DWORD* lpNumberOfBytesRead, void* lpOverlapped);
__declspec(dllimport) LPSTR __stdcall GetCommandLineA(void);
__declspec(dllimport) DWORD __stdcall GetModuleFileNameA(HMODULE hModule, LPSTR lpFilename, DWORD nSize);
__declspec(dllimport) HMODULE __stdcall LoadLibraryA(LPCSTR lpLibFileName);
__declspec(dllimport) BOOL __stdcall FreeLibrary(HMODULE hLibModule);
__declspec(dllimport) void* __stdcall GetProcAddress(HMODULE hModule, LPCSTR lpProcName);
__declspec(dllimport) DWORD __stdcall GetLastError(void);
__declspec(dllimport) BOOL __stdcall IsDebuggerPresent(void);
__declspec(dllimport) BOOL __stdcall CheckRemoteDebuggerPresent(HANDLE hProcess, BOOL* pbDebuggerPresent);
__declspec(dllimport) HANDLE __stdcall GetCurrentProcess(void);
__declspec(dllimport) DWORD __stdcall GetCurrentProcessId(void);
__declspec(dllimport) void* __stdcall VirtualAlloc(void* lpAddress, SIZE_T dwSize, DWORD flAllocationType, DWORD flProtect);
__declspec(dllimport) BOOL __stdcall VirtualProtect(void* lpAddress, SIZE_T dwSize, DWORD flNewProtect, DWORD* lpflOldProtect);
__declspec(dllimport) BOOL __stdcall VirtualFree(void* lpAddress, SIZE_T dwSize, DWORD dwFreeType);
__declspec(dllimport) BOOL __stdcall FlushInstructionCache(HANDLE hProcess, const void* lpBaseAddress, SIZE_T dwSize);
__declspec(dllimport) DWORD __stdcall GetProcessHeaps(DWORD NumberOfHeaps, HANDLE* ProcessHeaps);
__declspec(dllimport) BOOL __stdcall QueryPerformanceCounter(int64_t* lpPerformanceCount);
__declspec(dllimport) BOOL __stdcall QueryPerformanceFrequency(int64_t* lpFrequency);
__declspec(dllimport) HANDLE __stdcall FindFirstFileA(LPCSTR lpFileName, WIN32_FIND_DATAA* lpFindFileData);
__declspec(dllimport) BOOL __stdcall FindNextFileA(HANDLE hFindFile, WIN32_FIND_DATAA* lpFindFileData);
__declspec(dllimport) BOOL __stdcall FindClose(HANDLE hFindFile);
__declspec(dllimport) BOOL __stdcall CreateProcessA(LPCSTR lpApplicationName, LPSTR lpCommandLine, void* lpProcessAttributes, void* lpThreadAttributes, BOOL bInheritHandles, DWORD dwCreationFlags, void* lpEnvironment, LPCSTR lpCurrentDirectory, STARTUPINFOA* lpStartupInfo, PROCESS_INFORMATION* lpProcessInformation);
__declspec(dllimport) BOOL __stdcall CloseHandle(HANDLE hObject);
__declspec(dllimport) void __stdcall ExitProcess(DWORD uExitCode);

#define INVALID_HANDLE_VALUE ((HANDLE)(intptr_t)-1)
#define MEM_COMMIT  0x1000
#define MEM_RESERVE 0x2000
#define MEM_RELEASE 0x8000
#define PAGE_READWRITE    0x04
#define PAGE_EXECUTE_READ 0x20

/* =========================================================================
   Native Container Definitions (Sync with fortress_layers.h & memory_arena_pool.c)
   ========================================================================= */
#define FORTRESS_RING_CAPACITY 1024
#define FORTRESS_SLOT_SIZE     256

typedef struct {
    uint32_t threat_mask;
    size_t threat_offset;
    uint32_t matched_pattern;
    uint64_t cycles_consumed;
} fortress_simd_result_t;

typedef struct {
    uint64_t tsc_overhead;
    uint64_t measured_delta;
    bool is_debugger_present;
    bool is_hypervisor_hook;
    uint32_t entropy_seed;
} fortress_chrono_report_t;

typedef struct __attribute__((aligned(64))) {
    uint8_t data[FORTRESS_SLOT_SIZE];
    uint32_t len;
    uint32_t sequence;
    uint32_t flags;
    uint8_t pad[16];
} fortress_ring_slot_t;

typedef struct __attribute__((aligned(64))) {
    volatile uint64_t head;
    uint8_t pad0[56];
    volatile uint64_t tail;
    uint8_t pad1[56];
    uint32_t capacity;
    uint32_t mask;
    uint8_t pad2[56];
    fortress_ring_slot_t slots[FORTRESS_RING_CAPACITY];
} fortress_ring_buffer_t;

typedef struct {
    int16_t coeffs[256];
} fortress_poly_t;

typedef struct {
    uint8_t *buffer;
    size_t capacity;
    size_t offset;
    size_t peak_used;
    uint32_t alloc_calls;
} NexMemoryArena;

/* Function pointer types for dynamic DLL profiling */
typedef int (*fn_fortress_simd_scan_t)(const uint8_t *, size_t, fortress_simd_result_t *);
typedef int (*fn_fortress_chrono_verify_t)(fortress_chrono_report_t *);
typedef int (*fn_fortress_ring_init_t)(fortress_ring_buffer_t *);
typedef bool (*fn_fortress_ring_push_t)(fortress_ring_buffer_t *, const uint8_t *, size_t, uint32_t);
typedef bool (*fn_fortress_ring_pop_t)(fortress_ring_buffer_t *, uint8_t *, size_t *, uint32_t *);
typedef void (*fn_fortress_ntt_forward_t)(fortress_poly_t *);
typedef void (*fn_fortress_ntt_inverse_t)(fortress_poly_t *);
typedef void (*fn_fortress_chacha20_t)(const uint8_t *, const uint8_t *, uint32_t, const uint8_t *, uint8_t *, size_t);

typedef int32_t (*fn_nexium_version_t)(char *, size_t);
typedef float (*fn_nexium_cosine_t)(const float *, const float *, size_t);
typedef int32_t (*fn_nexium_safety_t)(const char *, char *, size_t);
typedef int32_t (*fn_nexium_mask_pii_t)(const char *, char *, size_t);
typedef int32_t (*fn_nexium_chunk_text_t)(const char *, size_t, size_t, char *, size_t);

/* Global handles & telemetry (visible in x64dbg symbol watch) */
static HMODULE g_hFortressDll = NULL;
static HMODULE g_hNexiumDll   = NULL;
static int64_t g_qpcFreq      = 1;

static char g_baseDir[512];
static char g_distDir[512];

static fn_fortress_simd_scan_t     p_simd_scan     = NULL;
static fn_fortress_chrono_verify_t p_chrono_verify = NULL;
static fn_fortress_ring_init_t     p_ring_init     = NULL;
static fn_fortress_ring_push_t     p_ring_push     = NULL;
static fn_fortress_ring_pop_t      p_ring_pop      = NULL;
static fn_fortress_ntt_forward_t   p_ntt_forward   = NULL;
static fn_fortress_ntt_inverse_t   p_ntt_inverse   = NULL;
static fn_fortress_chacha20_t      p_chacha20      = NULL;

static fn_nexium_version_t         p_nex_version   = NULL;
static fn_nexium_cosine_t          p_nex_cosine    = NULL;
static fn_nexium_safety_t          p_nex_safety    = NULL;
static fn_nexium_mask_pii_t        p_nex_mask_pii  = NULL;
static fn_nexium_chunk_text_t      p_nex_chunk     = NULL;

typedef struct {
    uint64_t rdtsc_peb_check;
    uint64_t rdtsc_dll_load;
    uint64_t rdtsc_simd_10k;
    uint64_t rdtsc_chacha_5k;
    uint64_t rdtsc_ntt_1k;
    uint64_t rdtsc_rust_calls;
    uint64_t arena_capacity_bytes;
    uint64_t arena_used_bytes;
    uint64_t arena_unused_bytes;
    uint64_t ring_container_bytes;
    uint64_t ring_unused_slots;
    uint64_t dist_total_bytes;
    uint32_t fortress_exports_resolved;
    uint32_t fortress_exports_dormant;
    uint32_t rust_exports_resolved;
    uint32_t heap_count;
} NexLowLevelReport;

static volatile NexLowLevelReport g_report;

/* =========================================================================
   Minimal String & Output Helpers
   ========================================================================= */
static size_t cstr_len(const char *s) {
    size_t n = 0;
    while (s && s[n]) n++;
    return n;
}

static void cstr_copy(char *dst, const char *src, size_t cap) {
    if (!dst || cap == 0) return;
    size_t i = 0;
    while (src && src[i] && i + 1 < cap) {
        dst[i] = src[i];
        i++;
    }
    dst[i] = '\0';
}

static void cstr_cat(char *dst, const char *src, size_t cap) {
    size_t n = cstr_len(dst);
    if (n >= cap) return;
    cstr_copy(dst + n, src, cap - n);
}

static void mem_zero_bytes(void *p, size_t n) {
    volatile uint8_t *b = (volatile uint8_t *)p;
    for (size_t i = 0; i < n; i++) b[i] = 0;
}

static bool cstr_contains_ci(const char *hay, const char *needle) {
    if (!hay || !needle || !needle[0]) return false;
    for (size_t i = 0; hay[i]; i++) {
        size_t j = 0;
        while (needle[j]) {
            char a = hay[i + j];
            char b = needle[j];
            if (a >= 'A' && a <= 'Z') a += 32;
            if (b >= 'A' && b <= 'Z') b += 32;
            if (a != b) break;
            j++;
        }
        if (!needle[j]) return true;
    }
    return false;
}

static void out_str(const char *s) {
    HANDLE hOut = GetStdHandle((DWORD)-11);
    if (!hOut || hOut == INVALID_HANDLE_VALUE) return;
    DWORD written = 0;
    WriteFile(hOut, s, (DWORD)cstr_len(s), &written, NULL);
}

static void out_u64(uint64_t v) {
    char buf[32];
    int idx = 0;
    if (v == 0) {
        buf[idx++] = '0';
    } else {
        char tmp[32];
        int t = 0;
        while (v > 0) {
            tmp[t++] = (char)('0' + (v % 10));
            v /= 10;
        }
        while (t > 0) buf[idx++] = tmp[--t];
    }
    buf[idx] = '\0';
    out_str(buf);
}

static void out_hex64(uint64_t v) {
    static const char H[] = "0123456789ABCDEF";
    char buf[19];
    buf[0] = '0';
    buf[1] = 'x';
    for (int i = 0; i < 16; i++) {
        buf[2 + i] = H[(v >> ((15 - i) * 4)) & 0xF];
    }
    buf[18] = '\0';
    out_str(buf);
}

static uint64_t NOINLINE nex_rdtsc(void) {
    uint32_t lo = 0, hi = 0;
    __asm__ __volatile__("lfence; rdtsc" : "=a"(lo), "=d"(hi));
    return ((uint64_t)hi << 32) | lo;
}

static uint64_t nex_qpc_us(int64_t ticks) {
    if (g_qpcFreq <= 0) return 0;
    return (uint64_t)((ticks * 1000000LL) / g_qpcFreq);
}

static void resolve_paths(void) {
    char exePath[512];
    exePath[0] = '\0';
    DWORD n = GetModuleFileNameA(NULL, exePath, (DWORD)sizeof(exePath));
    if (n == 0) {
        cstr_copy(exePath, ".", sizeof(exePath));
    } else if (n >= (DWORD)sizeof(exePath)) {
        exePath[sizeof(exePath) - 1] = '\0';
        size_t lastSlash = (size_t)-1;
        for (size_t i = 0; exePath[i]; i++) {
            if (exePath[i] == '\\' || exePath[i] == '/') lastSlash = i;
        }
        if (lastSlash != (size_t)-1 && lastSlash > 0) exePath[lastSlash] = '\0';
    } else {
        size_t lastSlash = (size_t)-1;
        for (size_t i = 0; i < (size_t)n && exePath[i]; i++) {
            if (exePath[i] == '\\' || exePath[i] == '/') lastSlash = i;
        }
        if (lastSlash != (size_t)-1 && lastSlash > 0) exePath[lastSlash] = '\0';
    }
    cstr_copy(g_baseDir, exePath, sizeof(g_baseDir));
    cstr_copy(g_distDir, g_baseDir, sizeof(g_distDir));
    cstr_cat(g_distDir, "\\..\\dist", sizeof(g_distDir));
}

/* =========================================================================
   STAGE 1: PEB / Debugger & RDTSC Integrity Check
   ========================================================================= */
NOINLINE void nex_stage_peb_and_debugger_probe(bool *outDebuggerAttached) {
    uint64_t t0 = nex_rdtsc();
    const uint8_t *peb = NULL;
    __asm__ __volatile__("movq %%gs:0x60, %0" : "=r"(peb));

    BOOL apiDbg = IsDebuggerPresent();
    BOOL remDbg = 0;
    CheckRemoteDebuggerPresent(GetCurrentProcess(), &remDbg);

    uint8_t pebBeingDebugged = peb ? peb[2] : 0;
    uint32_t pebNtGlobalFlag = peb ? *(const uint32_t *)(peb + 0xBC) : 0;
    bool dbg = (apiDbg != 0) || (remDbg != 0) || (pebBeingDebugged != 0) || ((pebNtGlobalFlag & 0x70) == 0x70);
    if (outDebuggerAttached) *outDebuggerAttached = dbg;

    uint64_t t1 = nex_rdtsc();
    g_report.rdtsc_peb_check = t1 - t0;

    out_str("\n[STAGE 1] PEB / TEB & Debugger Probe\n");
    out_str("  PID                  : "); out_u64(GetCurrentProcessId()); out_str("\n");
    out_str("  PEB Base (GS:[0x60]) : "); out_hex64((uint64_t)(uintptr_t)peb); out_str("\n");
    out_str("  PEB.BeingDebugged    : "); out_u64(pebBeingDebugged); out_str("\n");
    out_str("  PEB.NtGlobalFlag     : "); out_hex64(pebNtGlobalFlag); out_str("\n");
    out_str("  IsDebuggerPresent()  : "); out_u64((uint64_t)apiDbg); out_str("\n");
    out_str("  RemoteDebuggerPresent: "); out_u64((uint64_t)remDbg); out_str("\n");
    out_str("  RDTSC Delta (cycles) : "); out_u64(g_report.rdtsc_peb_check); out_str("\n");
}

/* =========================================================================
   STAGE 2: Load fortress_native.dll & nexium_core.dll + Audit Export Usage
   ========================================================================= */
NOINLINE void nex_stage_load_native_dlls(void) {
    uint64_t t0 = nex_rdtsc();
    char pathBuf[512];

    size_t baseLen = cstr_len(g_baseDir);
    if (baseLen + 24 < sizeof(pathBuf)) {
        cstr_copy(pathBuf, g_baseDir, sizeof(pathBuf));
        cstr_cat(pathBuf, "\\fortress_native.dll", sizeof(pathBuf));
        g_hFortressDll = LoadLibraryA(pathBuf);

        cstr_copy(pathBuf, g_baseDir, sizeof(pathBuf));
        cstr_cat(pathBuf, "\\nexium_core.dll", sizeof(pathBuf));
        g_hNexiumDll = LoadLibraryA(pathBuf);
    }

    uint32_t fResolved = 0;
    uint32_t rResolved = 0;

    if (g_hFortressDll) {
        p_simd_scan     = (fn_fortress_simd_scan_t)GetProcAddress(g_hFortressDll, "fortress_simd_scan");
        p_chrono_verify = (fn_fortress_chrono_verify_t)GetProcAddress(g_hFortressDll, "fortress_chrono_verify_integrity");
        p_ring_init     = (fn_fortress_ring_init_t)GetProcAddress(g_hFortressDll, "fortress_ring_init");
        p_ring_push     = (fn_fortress_ring_push_t)GetProcAddress(g_hFortressDll, "fortress_ring_push");
        p_ring_pop      = (fn_fortress_ring_pop_t)GetProcAddress(g_hFortressDll, "fortress_ring_pop");
        p_ntt_forward   = (fn_fortress_ntt_forward_t)GetProcAddress(g_hFortressDll, "fortress_ntt_forward");
        p_ntt_inverse   = (fn_fortress_ntt_inverse_t)GetProcAddress(g_hFortressDll, "fortress_ntt_inverse");
        p_chacha20      = (fn_fortress_chacha20_t)GetProcAddress(g_hFortressDll, "fortress_vault_chacha20_stream");

        static const char *allFortressExports[32] = {
            "fortress_cet_init", "fortress_cet_push_return", "fortress_cet_verify_indirect_target", "fortress_cet_verify_return",
            "fortress_chrono_inject_jitter", "fortress_chrono_verify_integrity", "fortress_ept_create_split_page", "fortress_ept_fetch_memory",
            "fortress_landlock_enforce_path_sandbox", "fortress_ntt_forward", "fortress_ntt_inverse", "fortress_ntt_pointwise_mul",
            "fortress_pac_authenticate", "fortress_pac_sign", "fortress_page_guard_check_rop_pivot", "fortress_page_guard_init",
            "fortress_page_guard_mutate", "fortress_page_guard_verify", "fortress_pmu_analyze_threats", "fortress_pmu_read_telemetry",
            "fortress_ring_init", "fortress_ring_pop", "fortress_ring_push", "fortress_seccomp_jail_check",
            "fortress_seccomp_jail_init", "fortress_simd_scan", "fortress_vault_aes256_encrypt_block", "fortress_vault_chacha20_stream",
            "fortress_watchdog_check", "fortress_watchdog_heartbeat", "fortress_watchdog_init", "fortress_xdp_filter_packet"
        };
        for (int i = 0; i < 32; i++) {
            if (GetProcAddress(g_hFortressDll, allFortressExports[i])) fResolved++;
        }
    }

    if (g_hNexiumDll) {
        p_nex_version  = (fn_nexium_version_t)GetProcAddress(g_hNexiumDll, "nexium_version");
        p_nex_cosine   = (fn_nexium_cosine_t)GetProcAddress(g_hNexiumDll, "nexium_cosine_similarity");
        p_nex_safety   = (fn_nexium_safety_t)GetProcAddress(g_hNexiumDll, "nexium_safety_scan");
        p_nex_mask_pii = (fn_nexium_mask_pii_t)GetProcAddress(g_hNexiumDll, "nexium_mask_pii");
        p_nex_chunk    = (fn_nexium_chunk_text_t)GetProcAddress(g_hNexiumDll, "nexium_chunk_text");

        static const char *allRustExports[15] = {
            "nexium_version", "nexium_cosine_similarity", "nexium_batch_cosine_similarity",
            "nexium_top_k_rerank", "nexium_chunk_text", "nexium_safety_scan",
            "nexium_mask_pii", "nexium_bm25_score_batch", "nexium_str_similarity",
            "nexium_cot_decompose", "nexium_tot_evaluate_branches", "nexium_symbolic_verify",
            "nexium_mcts_thought_rollout", "nexium_supercomputer_gemm_benchmark", "nexium_micro_thinking_run"
        };
        for (int i = 0; i < 15; i++) {
            if (GetProcAddress(g_hNexiumDll, allRustExports[i])) rResolved++;
        }
    }

    uint64_t t1 = nex_rdtsc();
    g_report.rdtsc_dll_load = t1 - t0;
    g_report.fortress_exports_resolved = fResolved;
    g_report.fortress_exports_dormant  = (fResolved > 7) ? (fResolved - 7) : 0; /* 7 bound by fortress-native-engine.cjs */
    g_report.rust_exports_resolved     = rResolved;

    out_str("\n[STAGE 2] Native DLL Load & Dormant Symbol Audit\n");
    out_str("  fortress_native.dll  : "); out_hex64((uint64_t)(uintptr_t)g_hFortressDll);
    out_str(" (exports resolved: "); out_u64(fResolved); out_str("/32)\n");
    out_str("  nexium_core.dll      : "); out_hex64((uint64_t)(uintptr_t)g_hNexiumDll);
    out_str(" (exports resolved: "); out_u64(rResolved); out_str("/15)\n");
    out_str("  RDTSC Load Latency   : "); out_u64(g_report.rdtsc_dll_load); out_str(" cycles\n");
}

/* =========================================================================
   STAGE 3: Hardware Cycle Latency Benchmark (SIMD + ChaCha20 + PQC NTT + Rust)
   ========================================================================= */
NOINLINE void nex_stage_bench_fortress_and_rust(void) {
    out_str("\n[STAGE 3] Low-Level CPU Cycle Latency Benchmarks\n");
    int64_t q0 = 0, q1 = 0;

    if (p_chrono_verify) {
        fortress_chrono_report_t cr;
        mem_zero_bytes(&cr, sizeof(cr));
        int ok = p_chrono_verify(&cr);
        out_str("  Fortress Chrono Sentinel : ok="); out_u64((uint64_t)(ok == 0));
        if (ok == 0) {
            out_str(" dbg="); out_u64((uint64_t)cr.is_debugger_present);
            out_str(" ovh="); out_u64(cr.tsc_overhead); out_str(" delta="); out_u64(cr.measured_delta);
        }
        out_str("\n");
    }

    if (p_simd_scan) {
        const uint8_t payload[] = "POST /api/chat?msg=' OR 1=1 HTTP/1.1\r\nHost: nexchat\r\n\r\n";
        fortress_simd_result_t res;
        mem_zero_bytes(&res, sizeof(res));
        uint64_t c0 = nex_rdtsc();
        QueryPerformanceCounter(&q0);
        for (int i = 0; i < 10000; i++) {
            p_simd_scan(payload, sizeof(payload) - 1, &res);
        }
        QueryPerformanceCounter(&q1);
        uint64_t c1 = nex_rdtsc();
        g_report.rdtsc_simd_10k = c1 - c0;
        out_str("  AVX2 SIMD Scan x10,000   : "); out_u64(g_report.rdtsc_simd_10k);
        out_str(" cycles ("); out_u64(nex_qpc_us(q1 - q0)); out_str(" us, mask="); out_hex64(res.threat_mask); out_str(")\n");
    }

    if (p_chacha20) {
        uint8_t key[32]; uint8_t nonce[12]; uint8_t inb[256]; uint8_t outb[256];
        for (int i = 0; i < 32; i++) key[i] = (uint8_t)(i ^ 0xA5);
        for (int i = 0; i < 12; i++) nonce[i] = (uint8_t)(i + 1);
        for (int i = 0; i < 256; i++) inb[i] = (uint8_t)i;
        uint64_t c0 = nex_rdtsc();
        QueryPerformanceCounter(&q0);
        for (int i = 0; i < 5000; i++) {
            p_chacha20(key, nonce, (uint32_t)i, inb, outb, sizeof(inb));
        }
        QueryPerformanceCounter(&q1);
        uint64_t c1 = nex_rdtsc();
        g_report.rdtsc_chacha_5k = c1 - c0;
        out_str("  ChaCha20-256B x5,000     : "); out_u64(g_report.rdtsc_chacha_5k);
        out_str(" cycles ("); out_u64(nex_qpc_us(q1 - q0)); out_str(" us)\n");
    }

    if (p_ntt_forward && p_ntt_inverse) {
        fortress_poly_t poly;
        for (int i = 0; i < 256; i++) poly.coeffs[i] = (int16_t)(i * 7 % 3329);
        uint64_t c0 = nex_rdtsc();
        QueryPerformanceCounter(&q0);
        for (int i = 0; i < 1000; i++) {
            p_ntt_forward(&poly);
            p_ntt_inverse(&poly);
        }
        QueryPerformanceCounter(&q1);
        uint64_t c1 = nex_rdtsc();
        g_report.rdtsc_ntt_1k = c1 - c0;
        out_str("  Kyber NTT+iNTT x1,000    : "); out_u64(g_report.rdtsc_ntt_1k);
        out_str(" cycles ("); out_u64(nex_qpc_us(q1 - q0)); out_str(" us)\n");
    }

    if (p_nex_version && p_nex_cosine && p_nex_safety) {
        char verBuf[128];
        char outBuf[512];
        char piiBuf[512];
        char chunkBuf[512];
        mem_zero_bytes(verBuf, sizeof(verBuf));
        mem_zero_bytes(outBuf, sizeof(outBuf));
        mem_zero_bytes(piiBuf, sizeof(piiBuf));
        mem_zero_bytes(chunkBuf, sizeof(chunkBuf));
        float v1[8] = {1.0f, 0.5f, 0.25f, 0.1f, 0.9f, 0.3f, 0.7f, 0.2f};
        float v2[8] = {0.9f, 0.4f, 0.20f, 0.2f, 0.8f, 0.3f, 0.6f, 0.1f};
        uint64_t c0 = nex_rdtsc();
        if (p_nex_version(verBuf, sizeof(verBuf)) < 0) {
            cstr_copy(verBuf, "unknown", sizeof(verBuf));
        }
        float sim = 0.0f;
        for (int i = 0; i < 2000; i++) {
            sim += p_nex_cosine(v1, v2, 8);
        }
        int32_t rcSafety = p_nex_safety("SELECT * FROM users; <script>alert(1)</script>", outBuf, sizeof(outBuf));
        int32_t rcPii = p_nex_mask_pii ? p_nex_mask_pii("Contact test@example.com or 555-123-4567", piiBuf, sizeof(piiBuf)) : 0;
        int32_t rcChunk = p_nex_chunk ? p_nex_chunk("NEXCHAT native diagnostic container telemetry check.", 24, 4, chunkBuf, sizeof(chunkBuf)) : 0;
        uint64_t c1 = nex_rdtsc();
        g_report.rdtsc_rust_calls = c1 - c0;
        uint64_t simAccum = (sim >= 0.0f && sim < 1.0e18f) ? (uint64_t)sim : 0ULL;
        out_str("  Rust Core (") ; out_str(verBuf); out_str(") : "); out_u64(g_report.rdtsc_rust_calls);
        out_str(" cycles (sim_accum="); out_u64(simAccum);
        out_str(", rc="); out_u64((uint64_t)(rcSafety >= 0 && rcPii >= 0 && rcChunk >= 0)); out_str(")\n");
    }
}

/* =========================================================================
   STAGE 4: Low-Level Memory Containers, Unused Slack & VirtualAlloc W^X Probe
   ========================================================================= */
static void* arena_alloc_aligned(NexMemoryArena *arena, size_t size, size_t align) {
    if (!arena || !arena->buffer || size == 0 || align == 0 || (align & (align - 1)) != 0) return NULL;
    if (arena->offset > arena->capacity) return NULL;

    uintptr_t base = (uintptr_t)arena->buffer;
    uintptr_t cur = base + arena->offset;
    if (cur < base) return NULL;

    uintptr_t mask = (uintptr_t)(align - 1);
    if (cur > ((uintptr_t)-1) - mask) return NULL;

    uintptr_t aligned = (cur + mask) & ~mask;
    size_t alignedOff = (size_t)(aligned - base);
    if (alignedOff >= arena->capacity || size > arena->capacity - alignedOff) return NULL;

    size_t nextOff = alignedOff + size;
    arena->offset = nextOff;
    if (nextOff > arena->peak_used) arena->peak_used = nextOff;
    arena->alloc_calls++;
    return (void *)aligned;
}

NOINLINE void nex_stage_container_and_heap_audit(void) {
    out_str("\n[STAGE 4] Low-Level Containers, Heap & Unused Capacity Audit\n");

    /* 1. Linear MemoryArena probe (512 KB VirtualAlloc) */
    const size_t ARENA_CAP = 512 * 1024;
    NexMemoryArena arena;
    arena.buffer = (uint8_t *)VirtualAlloc(NULL, ARENA_CAP, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
    arena.capacity = arena.buffer ? ARENA_CAP : 0;
    arena.offset = 0;
    arena.peak_used = 0;
    arena.alloc_calls = 0;

    if (arena.buffer) {
        /* Allocate 42 active 1024-byte message frame buffers, leave rest as unused reserved slack */
        for (int i = 0; i < 42; i++) {
            uint8_t *slot = (uint8_t *)arena_alloc_aligned(&arena, 1024, 64);
            if (slot) slot[0] = (uint8_t)(i & 0xFF);
        }
        g_report.arena_capacity_bytes = arena.capacity;
        g_report.arena_used_bytes     = arena.offset;
        g_report.arena_unused_bytes   = arena.capacity - arena.offset;

        out_str("  MemoryArena Base     : "); out_hex64((uint64_t)(uintptr_t)arena.buffer); out_str("\n");
        out_str("  MemoryArena Capacity : "); out_u64(g_report.arena_capacity_bytes); out_str(" bytes\n");
        out_str("  MemoryArena Used     : "); out_u64(g_report.arena_used_bytes); out_str(" bytes\n");
        out_str("  MemoryArena UNUSED   : "); out_u64(g_report.arena_unused_bytes); out_str(" bytes (pre-committed slack)\n");

        VirtualFree(arena.buffer, 0, MEM_RELEASE);
    }

    /* 2. Lock-free Ring Buffer container (sizeof = ~328 KB) */
    const size_t ringBytes = sizeof(fortress_ring_buffer_t);
    fortress_ring_buffer_t *ring = (fortress_ring_buffer_t *)VirtualAlloc(NULL, ringBytes, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
    if (ring && p_ring_init && p_ring_push && p_ring_pop) {
        p_ring_init(ring);
        const uint8_t msg[32] = "NEXCHAT_X64DBG_CONTAINER_TEST";
        for (uint32_t i = 0; i < 64; i++) {
            p_ring_push(ring, msg, sizeof(msg), i);
        }
        g_report.ring_container_bytes = ringBytes;
        g_report.ring_unused_slots = FORTRESS_RING_CAPACITY - 64;
        uint8_t tmp[FORTRESS_SLOT_SIZE];
        size_t outLen = 0; uint32_t outFlags = 0;
        for (uint32_t i = 0; i < 64; i++) {
            p_ring_pop(ring, tmp, &outLen, &outFlags);
        }
        out_str("  SPSC Ring Base       : "); out_hex64((uint64_t)(uintptr_t)ring); out_str("\n");
        out_str("  SPSC Ring Size       : "); out_u64(ringBytes); out_str(" bytes (1024 x 64B-aligned slots)\n");
        out_str("  SPSC Unused Slots    : "); out_u64(g_report.ring_unused_slots); out_str("/1024 idle\n");
    }
    if (ring) VirtualFree(ring, 0, MEM_RELEASE);

    /* 3. W^X Guard Page Transition Check + Active Process Heaps */
    void *wxPage = VirtualAlloc(NULL, 4096, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
    if (wxPage) {
        uint8_t *code = (uint8_t *)wxPage;
        code[0] = 0xB8; code[1] = 0x2A; code[2] = 0x00; code[3] = 0x00; code[4] = 0x00; /* mov eax, 42 */
        code[5] = 0xC3; /* ret */
        DWORD oldProt = 0;
        BOOL ok = VirtualProtect(wxPage, 4096, PAGE_EXECUTE_READ, &oldProt);
        int fnRes = -1;
        if (ok) {
            FlushInstructionCache(GetCurrentProcess(), wxPage, 4096);
            fnRes = ((int (*)(void))wxPage)();
        }
        out_str("  W^X JIT Canary Probe : "); out_str(ok ? "PAGE_EXECUTE_READ OK" : "FAIL");
        out_str(" (ret="); out_u64((uint64_t)fnRes); out_str(")\n");
        VirtualFree(wxPage, 0, MEM_RELEASE);
    }

    HANDLE heaps[64];
    DWORD heapCount = GetProcessHeaps(64, heaps);
    g_report.heap_count = heapCount;
    out_str("  Active Win32 Heaps   : "); out_u64(heapCount); out_str("\n");
}

/* =========================================================================
   STAGE 5: Scan Compiled dist/ Web Bundle Footprint (Chromium Payload Cause)
   ========================================================================= */
static uint64_t scan_dir_files(const char *dirPath, uint32_t *outCount, uint32_t depth) {
    if (!dirPath || depth > 16) return 0;

    size_t dirLen = 0;
    while (dirPath[dirLen]) dirLen++;
    if (dirLen + 3 >= 512) return 0;

    char pattern[512];
    cstr_copy(pattern, dirPath, sizeof(pattern));
    cstr_cat(pattern, "\\*", sizeof(pattern));

    WIN32_FIND_DATAA fd;
    HANDLE hFind = FindFirstFileA(pattern, &fd);
    if (hFind == INVALID_HANDLE_VALUE) return 0;

    uint64_t total = 0;
    do {
        if (fd.cFileName[0] == '.' && (fd.cFileName[1] == '\0' || (fd.cFileName[1] == '.' && fd.cFileName[2] == '\0'))) {
            continue;
        }
        size_t nameLen = 0;
        while (fd.cFileName[nameLen]) nameLen++;
        if (dirLen + 1 + nameLen + 1 > 512) continue;

        char full[512];
        cstr_copy(full, dirPath, sizeof(full));
        cstr_cat(full, "\\", sizeof(full));
        cstr_cat(full, fd.cFileName, sizeof(full));

        if (fd.dwFileAttributes & 0x10 /* DIRECTORY */) {
            total += scan_dir_files(full, outCount, depth + 1u);
        } else {
            uint64_t sz = ((uint64_t)fd.nFileSizeHigh << 32) | fd.nFileSizeLow;
            total += sz;
            if (outCount) (*outCount)++;
        }
    } while (FindNextFileA(hFind, &fd));

    FindClose(hFind);
    return total;
}

NOINLINE void nex_stage_scan_dist_bundle_footprint(void) {
    uint32_t fileCount = 0;
    uint64_t totalBytes = scan_dir_files(g_distDir, &fileCount, 0u);
    g_report.dist_total_bytes = totalBytes;

    out_str("\n[STAGE 5] Compiled Web Distribution (dist/) Footprint\n");
    out_str("  dist/ Path           : "); out_str(g_distDir); out_str("\n");
    out_str("  Files Count          : "); out_u64(fileCount); out_str("\n");
    out_str("  Total Payload Size   : "); out_u64(totalBytes); out_str(" bytes (");
    out_u64(totalBytes / (1024 * 1024)); out_str(" MB)\n");
}

/* =========================================================================
   STAGE 6: Optional Launch of 64-bit Desktop Wrapper (--launch)
   ========================================================================= */
NOINLINE void nex_stage_launch_desktop_host(void) {
    char cmdLine[1024];
    if (cstr_len(g_baseDir) + 16 >= sizeof(cmdLine)) {
        out_str("\n[STAGE 6] Base path too long to launch NEXCHAT.exe safely.\n");
        return;
    }
    cstr_copy(cmdLine, "\"", sizeof(cmdLine));
    cstr_cat(cmdLine, g_baseDir, sizeof(cmdLine));
    cstr_cat(cmdLine, "\\NEXCHAT.exe\"", sizeof(cmdLine));

    STARTUPINFOA si;
    PROCESS_INFORMATION pi;
    for (size_t i = 0; i < sizeof(si); i++) ((uint8_t *)&si)[i] = 0;
    for (size_t i = 0; i < sizeof(pi); i++) ((uint8_t *)&pi)[i] = 0;
    si.cb = sizeof(si);

    out_str("\n[STAGE 6] Spawning 64-bit NEXCHAT.exe Desktop Host...\n");
    if (CreateProcessA(NULL, cmdLine, NULL, NULL, 0, 0, NULL, g_baseDir, &si, &pi)) {
        out_str("  Spawned PID: "); out_u64(pi.dwProcessId); out_str("\n");
        CloseHandle(pi.hThread);
        CloseHandle(pi.hProcess);
    } else {
        out_str("  CreateProcessA failed, GetLastError="); out_u64(GetLastError()); out_str("\n");
    }
}

int main(void) {
    QueryPerformanceFrequency(&g_qpcFreq);
    resolve_paths();

    const char *cmd = GetCommandLineA();
    bool wantLaunch  = cstr_contains_ci(cmd, "--launch");
    bool wantPause   = cstr_contains_ci(cmd, "--pause");
    bool noPause     = cstr_contains_ci(cmd, "--nopause");
    bool dbgAttached = false;

    out_str("==================================================================\n");
    out_str("  NEXCHAT NATIVE x64 HOST & LOW-LEVEL DIAGNOSTIC HARNESS (PDB)\n");
    out_str("==================================================================\n");

    nex_stage_peb_and_debugger_probe(&dbgAttached);
    nex_stage_load_native_dlls();
    nex_stage_bench_fortress_and_rust();
    nex_stage_container_and_heap_audit();
    nex_stage_scan_dist_bundle_footprint();

    if (wantLaunch) {
        nex_stage_launch_desktop_host();
    }

    out_str("\n==================================================================\n");
    out_str("  X64DBG DIAGNOSTIC RUN COMPLETE - EXIT 0\n");
    out_str("==================================================================\n");

    if (!noPause && (wantPause || dbgAttached)) {
        out_str("\n[x64dbg Pause] Press Enter to exit...\n");
        HANDLE hIn = GetStdHandle((DWORD)-10);
        char buf[8]; DWORD read = 0;
        if (hIn && hIn != INVALID_HANDLE_VALUE) ReadFile(hIn, buf, sizeof(buf), &read, NULL);
    }

    if (g_hFortressDll) FreeLibrary(g_hFortressDll);
    if (g_hNexiumDll) FreeLibrary(g_hNexiumDll);
    ExitProcess(0);
    return 0;
}
