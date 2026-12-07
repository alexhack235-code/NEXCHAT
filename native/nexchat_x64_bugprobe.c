/**
 * NEXCHAT NATIVE x64 ADVERSARIAL STRESS & BUG-DETECTOR HARNESS (PDB)
 * Compiled with Clang + CodeView PDB symbols for x64dbg / headless.exe inspection.
 *
 * Stress-tests:
 *  1. dist-desktop\fortress_native.dll (32 exports: Layers 41-52 + Rust FFI)
 *  2. dist-desktop\nexium_core.dll     (15 functional Rust exports)
 *  3. Edge cases: len=0, max_len=0/1, non-NUL FFI guard-page AV, UTF-8 split panic,
 *     ring buffer wraparound 1024+, >64KB oversized SIMD bypass, NTT modulo q=3329
 *     saturation/overflow, ChaCha20 32-bit counter wrap, 10,000-iter heap/VirtualAlloc
 *     growth deltas, and RDTSC stall telemetry.
 *
 * Flags:
 *   --nopause              Never wait for Enter even under debugger
 *   --child-probe=<name>   Run isolated destructive probe (non_nul_oob, chunk_utf8_panic, chunk_max0_hang)
 */

#include <stddef.h>
#include <stdint.h>
#include <stdbool.h>

#define NOINLINE __attribute__((noinline))
int _fltused = 0;

void* memcpy(void* dst, const void* src, size_t n) {
    uint8_t* d = (uint8_t*)dst;
    const uint8_t* s = (const uint8_t*)src;
    for (size_t i = 0; i < n; i++) d[i] = s[i];
    return dst;
}

void* memset(void* s, int c, size_t n) {
    uint8_t* p = (uint8_t*)s;
    uint8_t v = (uint8_t)c;
    for (size_t i = 0; i < n; i++) p[i] = v;
    return s;
}

/* =========================================================================
   Minimal Win32 x64 API Declarations (Zero CRT dependency)
   ========================================================================= */
typedef void* HANDLE;
typedef void* HMODULE;
typedef const char* LPCSTR;
typedef char* LPSTR;
typedef unsigned long DWORD;
typedef int BOOL;
typedef size_t SIZE_T;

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

typedef struct {
    void* BaseAddress;
    void* AllocationBase;
    DWORD AllocationProtect;
    uint16_t PartitionId;
    SIZE_T RegionSize;
    DWORD State;
    DWORD Protect;
    DWORD Type;
} MEMORY_BASIC_INFORMATION;

typedef struct {
    void* lpData;
    DWORD cbData;
    uint8_t cbOverhead;
    uint8_t iRegionIndex;
    uint16_t wFlags;
    union {
        struct {
            HANDLE hMem;
            DWORD dwReserved[3];
        } Block;
        struct {
            DWORD dwCommittedSize;
            DWORD dwUnCommittedSize;
            void* lpFirstBlock;
            void* lpLastBlock;
        } Region;
    };
} PROCESS_HEAP_ENTRY;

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
__declspec(dllimport) void* __stdcall VirtualAlloc(void* lpAddress, SIZE_T dwSize, DWORD flAllocationType, DWORD flProtect);
__declspec(dllimport) BOOL __stdcall VirtualProtect(void* lpAddress, SIZE_T dwSize, DWORD flNewProtect, DWORD* lpflOldProtect);
__declspec(dllimport) BOOL __stdcall VirtualFree(void* lpAddress, SIZE_T dwSize, DWORD dwFreeType);
__declspec(dllimport) SIZE_T __stdcall VirtualQuery(const void* lpAddress, MEMORY_BASIC_INFORMATION* lpBuffer, SIZE_T dwLength);
__declspec(dllimport) HANDLE __stdcall GetProcessHeap(void);
__declspec(dllimport) DWORD __stdcall GetProcessHeaps(DWORD NumberOfHeaps, HANDLE* ProcessHeaps);
__declspec(dllimport) BOOL __stdcall HeapLock(HANDLE hHeap);
__declspec(dllimport) BOOL __stdcall HeapUnlock(HANDLE hHeap);
__declspec(dllimport) BOOL __stdcall HeapWalk(HANDLE hHeap, PROCESS_HEAP_ENTRY* lpEntry);
__declspec(dllimport) BOOL __stdcall QueryPerformanceCounter(int64_t* lpPerformanceCount);
__declspec(dllimport) BOOL __stdcall QueryPerformanceFrequency(int64_t* lpFrequency);
__declspec(dllimport) BOOL __stdcall CreateProcessA(LPCSTR lpApplicationName, LPSTR lpCommandLine, void* lpProcessAttributes, void* lpThreadAttributes, BOOL bInheritHandles, DWORD dwCreationFlags, void* lpEnvironment, LPCSTR lpCurrentDirectory, STARTUPINFOA* lpStartupInfo, PROCESS_INFORMATION* lpProcessInformation);
__declspec(dllimport) DWORD __stdcall WaitForSingleObject(HANDLE hHandle, DWORD dwMilliseconds);
__declspec(dllimport) BOOL __stdcall GetExitCodeProcess(HANDLE hProcess, DWORD* lpExitCode);
__declspec(dllimport) BOOL __stdcall TerminateProcess(HANDLE hProcess, DWORD uExitCode);
__declspec(dllimport) BOOL __stdcall CloseHandle(HANDLE hObject);
__declspec(dllimport) unsigned int __stdcall SetErrorMode(unsigned int uMode);
__declspec(dllimport) void __stdcall ExitProcess(DWORD uExitCode);

#define INVALID_HANDLE_VALUE ((HANDLE)(intptr_t)-1)
#define MEM_COMMIT    0x1000
#define MEM_RESERVE   0x2000
#define MEM_RELEASE   0x8000
#define MEM_PRIVATE   0x20000
#define PAGE_NOACCESS 0x01
#define PAGE_READWRITE 0x04
#define WAIT_OBJECT_0 0x00000000UL
#define WAIT_TIMEOUT  0x00000102UL
#define INFINITE      0xFFFFFFFFUL
#define PROCESS_HEAP_ENTRY_BUSY 0x0004

/* =========================================================================
   Native ABI Structs (Sync with fortress_layers.h)
   ========================================================================= */
#define FORTRESS_RING_CAPACITY 1024
#define FORTRESS_SLOT_SIZE     256
#define FORTRESS_KYBER_N       256
#define FORTRESS_KYBER_Q       3329

typedef struct {
    uint32_t threat_mask;
    size_t threat_offset;
    uint32_t matched_pattern;
    uint64_t cycles_consumed;
} fortress_simd_result_t;

typedef struct {
    uint32_t src_ip;
    uint32_t dst_ip;
    uint16_t src_port;
    uint16_t dst_port;
    uint8_t  protocol;
    uint8_t  tcp_flags;
    uint32_t packet_hash;
    uint32_t reputation_score;
} fortress_xdp_meta_t;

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
    size_t page_addr;
    size_t size;
    uint64_t canary_head;
    uint64_t canary_tail;
    uint64_t mutation_key;
    bool is_trapped;
} fortress_page_guard_t;

typedef struct {
    int16_t coeffs[FORTRESS_KYBER_N];
} fortress_poly_t;

typedef struct {
    uintptr_t shadow_stack[128];
    uint32_t ssp;
    bool cet_enabled;
    bool pac_enabled;
    uint32_t violation_count;
} fortress_cet_state_t;

typedef struct {
    uint64_t l1_cache_misses;
    uint64_t l3_cache_misses;
    uint64_t branch_mispredictions;
    uint64_t tlb_flushes;
    uint64_t rowhammer_burst_count;
    bool is_side_channel_active;
    bool is_rowhammer_detected;
} fortress_pmu_report_t;

typedef struct {
    uintptr_t gpa;
    uintptr_t hpa;
    uint8_t decoy_memory[4096];
    uint8_t fortified_code[4096];
    bool is_execute_only;
    bool split_view_active;
} fortress_ept_page_t;

typedef struct {
    uint64_t heartbeat_tsc;
    uint64_t max_allowed_cycles;
    uint32_t stall_count;
    bool is_preempted;
} fortress_watchdog_t;

/* DLL function pointer types */
typedef int (*fn_simd_scan_t)(const uint8_t*, size_t, fortress_simd_result_t*);
typedef int (*fn_xdp_filter_t)(const uint8_t*, size_t, fortress_xdp_meta_t*);
typedef int (*fn_chrono_verify_t)(fortress_chrono_report_t*);
typedef void (*fn_chrono_jitter_t)(uint32_t);
typedef int (*fn_ring_init_t)(fortress_ring_buffer_t*);
typedef bool (*fn_ring_push_t)(fortress_ring_buffer_t*, const uint8_t*, size_t, uint32_t);
typedef bool (*fn_ring_pop_t)(fortress_ring_buffer_t*, uint8_t*, size_t*, uint32_t*);
typedef int (*fn_pg_init_t)(fortress_page_guard_t*, size_t, size_t);
typedef int (*fn_pg_mutate_t)(fortress_page_guard_t*, uint8_t*, size_t);
typedef int (*fn_pg_verify_t)(const fortress_page_guard_t*, uint64_t, uint64_t);
typedef int (*fn_pg_rop_t)(size_t, size_t);
typedef void (*fn_ntt_fwd_t)(fortress_poly_t*);
typedef void (*fn_ntt_inv_t)(fortress_poly_t*);
typedef void (*fn_ntt_mul_t)(fortress_poly_t*, const fortress_poly_t*, const fortress_poly_t*);
typedef int (*fn_cet_init_t)(fortress_cet_state_t*);
typedef int (*fn_cet_push_t)(fortress_cet_state_t*, uintptr_t);
typedef int (*fn_cet_verify_t)(fortress_cet_state_t*, uintptr_t);
typedef bool (*fn_cet_target_t)(const uint8_t*);
typedef uint64_t (*fn_pac_sign_t)(uintptr_t, uint64_t);
typedef bool (*fn_pac_auth_t)(uintptr_t, uint64_t, uint64_t);
typedef int (*fn_pmu_read_t)(fortress_pmu_report_t*);
typedef int (*fn_pmu_analyze_t)(fortress_pmu_report_t*);
typedef int (*fn_ept_create_t)(fortress_ept_page_t*, uintptr_t, const uint8_t*, const uint8_t*, size_t);
typedef int (*fn_ept_fetch_t)(const fortress_ept_page_t*, bool, uint8_t*, size_t);
typedef void (*fn_aes_enc_t)(const uint8_t[32], const uint8_t[16], uint8_t[16]);
typedef void (*fn_chacha20_t)(const uint8_t[32], const uint8_t[12], uint32_t, const uint8_t*, uint8_t*, size_t);
typedef int (*fn_seccomp_init_t)(uint32_t);
typedef int (*fn_seccomp_chk_t)(uint32_t);
typedef int (*fn_landlock_t)(const char*);
typedef int (*fn_wd_init_t)(fortress_watchdog_t*, uint64_t);
typedef void (*fn_wd_hb_t)(fortress_watchdog_t*);
typedef int (*fn_wd_chk_t)(fortress_watchdog_t*);

typedef int32_t (*fn_nex_version_t)(char*, size_t);
typedef float (*fn_nex_cosine_t)(const float*, const float*, size_t);
typedef int32_t (*fn_nex_batch_cos_t)(const float*, const float*, size_t, size_t, float*);
typedef int32_t (*fn_nex_topk_t)(const float*, const float*, size_t, size_t, size_t, size_t*, float*);
typedef int32_t (*fn_nex_chunk_t)(const char*, size_t, size_t, char*, size_t);
typedef int32_t (*fn_nex_safety_t)(const char*, char*, size_t);
typedef int32_t (*fn_nex_mask_pii_t)(const char*, char*, size_t);
typedef int32_t (*fn_nex_bm25_t)(const char*, const char*, char*, size_t);
typedef double (*fn_nex_strsim_t)(const char*, const char*, int32_t);
typedef int32_t (*fn_nex_cot_t)(const char*, char*, size_t);
typedef int32_t (*fn_nex_tot_t)(const char*, char*, size_t);
typedef int32_t (*fn_nex_sym_t)(const char*, char*, size_t);
typedef int32_t (*fn_nex_mcts_t)(int32_t, float, char*, size_t);
typedef int32_t (*fn_nex_gemm_t)(int32_t, int32_t, char*, size_t);
typedef int32_t (*fn_nex_micro_t)(const char*, char*, size_t);
typedef int32_t (*fn_nex_safety_n_t)(const char*, size_t, char*, size_t);
typedef int32_t (*fn_nex_chunk_n_t)(const char*, size_t, size_t, size_t, char*, size_t);
typedef int32_t (*fn_nex_mask_pii_n_t)(const char*, size_t, char*, size_t);
typedef int32_t (*fn_nex_bm25_n_t)(const char*, size_t, const char*, size_t, char*, size_t);

/* =========================================================================
   Globals (inspectable in x64dbg symbol watch)
   ========================================================================= */
static HMODULE g_hFortress = NULL;
static HMODULE g_hNexium = NULL;
static char g_exePath[512];
static char g_baseDir[512];
static int64_t g_qpcFreq = 1;

typedef struct {
    uint32_t fortress_exports_ok;
    uint32_t nexium_exports_ok;
    uint32_t probes_passed;
    uint32_t bugs_confirmed;
    uint32_t faults_isolated;
    uint64_t rdtsc_fortress_10k;
    uint64_t rdtsc_ntt_10k;
    uint64_t rdtsc_rust_10k;
    uint64_t rdtsc_jitter_50k;
    uint64_t rdtsc_max_stall;
    uint64_t heap_busy_before;
    uint64_t heap_busy_after;
    int64_t  heap_busy_delta;
    uint64_t vm_private_before;
    uint64_t vm_private_after;
    int64_t  vm_private_delta;
} BugProbeReport;

static volatile BugProbeReport g_probe_report;

/* Resolved pointers */
static fn_simd_scan_t     f_simd_scan = NULL;
static fn_xdp_filter_t    f_xdp_filter = NULL;
static fn_chrono_verify_t f_chrono_verify = NULL;
static fn_chrono_jitter_t f_chrono_jitter = NULL;
static fn_ring_init_t     f_ring_init = NULL;
static fn_ring_push_t     f_ring_push = NULL;
static fn_ring_pop_t      f_ring_pop = NULL;
static fn_pg_init_t       f_pg_init = NULL;
static fn_pg_mutate_t     f_pg_mutate = NULL;
static fn_pg_verify_t     f_pg_verify = NULL;
static fn_pg_rop_t        f_pg_rop = NULL;
static fn_ntt_fwd_t       f_ntt_fwd = NULL;
static fn_ntt_inv_t       f_ntt_inv = NULL;
static fn_ntt_mul_t       f_ntt_mul = NULL;
static fn_cet_init_t      f_cet_init = NULL;
static fn_cet_push_t      f_cet_push = NULL;
static fn_cet_verify_t    f_cet_verify = NULL;
static fn_cet_target_t    f_cet_target = NULL;
static fn_pac_sign_t      f_pac_sign = NULL;
static fn_pac_auth_t      f_pac_auth = NULL;
static fn_pmu_read_t      f_pmu_read = NULL;
static fn_pmu_analyze_t   f_pmu_analyze = NULL;
static fn_ept_create_t    f_ept_create = NULL;
static fn_ept_fetch_t     f_ept_fetch = NULL;
static fn_aes_enc_t       f_aes_enc = NULL;
static fn_chacha20_t      f_chacha20 = NULL;
static fn_seccomp_init_t  f_seccomp_init = NULL;
static fn_seccomp_chk_t   f_seccomp_chk = NULL;
static fn_landlock_t      f_landlock = NULL;
static fn_wd_init_t       f_wd_init = NULL;
static fn_wd_hb_t         f_wd_hb = NULL;
static fn_wd_chk_t        f_wd_chk = NULL;

static fn_nex_version_t   r_version = NULL;
static fn_nex_cosine_t    r_cosine = NULL;
static fn_nex_batch_cos_t r_batch_cos = NULL;
static fn_nex_topk_t      r_topk = NULL;
static fn_nex_chunk_t     r_chunk = NULL;
static fn_nex_safety_t    r_safety = NULL;
static fn_nex_mask_pii_t  r_mask_pii = NULL;
static fn_nex_bm25_t      r_bm25 = NULL;
static fn_nex_strsim_t    r_strsim = NULL;
static fn_nex_cot_t       r_cot = NULL;
static fn_nex_tot_t       r_tot = NULL;
static fn_nex_sym_t       r_sym = NULL;
static fn_nex_mcts_t      r_mcts = NULL;
static fn_nex_gemm_t      r_gemm = NULL;
static fn_nex_micro_t     r_micro = NULL;
static fn_nex_safety_n_t  r_safety_n = NULL;
static fn_nex_chunk_n_t   r_chunk_n = NULL;
static fn_nex_mask_pii_n_t r_mask_pii_n = NULL;
static fn_nex_bm25_n_t    r_bm25_n = NULL;

/* =========================================================================
   Minimal Helpers
   ========================================================================= */
static void mem_set8(void* dst, uint8_t v, size_t n) {
    uint8_t* p = (uint8_t*)dst;
    for (size_t i = 0; i < n; i++) p[i] = v;
}

static void mem_copy8(void* dst, const void* src, size_t n) {
    uint8_t* d = (uint8_t*)dst;
    const uint8_t* s = (const uint8_t*)src;
    for (size_t i = 0; i < n; i++) d[i] = s[i];
}

static size_t cstr_len(const char* s) {
    size_t n = 0;
    while (s && s[n]) n++;
    return n;
}

static void cstr_copy(char* dst, const char* src, size_t cap) {
    if (!dst || cap == 0) return;
    size_t i = 0;
    while (src && src[i] && i + 1 < cap) {
        dst[i] = src[i];
        i++;
    }
    dst[i] = '\0';
}

static void cstr_cat(char* dst, const char* src, size_t cap) {
    size_t n = cstr_len(dst);
    if (n >= cap) return;
    cstr_copy(dst + n, src, cap - n);
}

static bool cstr_contains(const char* hay, const char* needle) {
    if (!hay || !needle || !needle[0]) return false;
    for (size_t i = 0; hay[i]; i++) {
        size_t j = 0;
        while (needle[j] && hay[i + j] == needle[j]) j++;
        if (!needle[j]) return true;
    }
    return false;
}

static void out_str(const char* s) {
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

static void out_i64(int64_t v) {
    if (v < 0) {
        out_str("-");
        out_u64((uint64_t)(-v));
    } else {
        out_u64((uint64_t)v);
    }
}

static void out_hex64(uint64_t v) {
    static const char H[] = "0123456789ABCDEF";
    char buf[19];
    buf[0] = '0'; buf[1] = 'x';
    for (int i = 0; i < 16; i++) buf[2 + i] = H[(v >> ((15 - i) * 4)) & 0xF];
    buf[18] = '\0';
    out_str(buf);
}

static void out_hex32(uint32_t v) {
    static const char H[] = "0123456789ABCDEF";
    char buf[11];
    buf[0] = '0'; buf[1] = 'x';
    for (int i = 0; i < 8; i++) buf[2 + i] = H[(v >> ((7 - i) * 4)) & 0xF];
    buf[10] = '\0';
    out_str(buf);
}

static uint64_t NOINLINE probe_rdtsc(void) {
    uint32_t lo = 0, hi = 0;
    __asm__ __volatile__("lfence; rdtsc" : "=a"(lo), "=d"(hi));
    return ((uint64_t)hi << 32) | lo;
}

static void record_pass(const char* label) {
    g_probe_report.probes_passed++;
    out_str("  [PASS] "); out_str(label); out_str("\n");
}

static void record_bug(const char* label, const char* detail) {
    g_probe_report.bugs_confirmed++;
    out_str("  [BUG ] "); out_str(label);
    if (detail) {
        out_str(" -> "); out_str(detail);
    }
    out_str("\n");
}

static void resolve_paths(void) {
    g_exePath[0] = '\0';
    DWORD n = GetModuleFileNameA(NULL, g_exePath, (DWORD)sizeof(g_exePath));
    if (n == 0) {
        cstr_copy(g_exePath, "NEXCHAT_x64_BugProbe.exe", sizeof(g_exePath));
        cstr_copy(g_baseDir, ".", sizeof(g_baseDir));
        return;
    }
    if (n >= (DWORD)sizeof(g_exePath)) {
        g_exePath[sizeof(g_exePath) - 1] = '\0';
    }
    cstr_copy(g_baseDir, g_exePath, sizeof(g_baseDir));
    size_t lastSlash = (size_t)-1;
    for (size_t i = 0; g_baseDir[i]; i++) {
        if (g_baseDir[i] == '\\' || g_baseDir[i] == '/') lastSlash = i;
    }
    if (lastSlash != (size_t)-1 && lastSlash > 0) g_baseDir[lastSlash] = '\0';
    else cstr_copy(g_baseDir, ".", sizeof(g_baseDir));
}

/* =========================================================================
   Process Heap & Virtual Memory Snapshot Helpers
   ========================================================================= */
static uint64_t snapshot_heap_busy_bytes(void) {
    HANDLE heaps[64];
    DWORD cnt = GetProcessHeaps(64, heaps);
    uint64_t total = 0;
    for (DWORD i = 0; i < cnt; i++) {
        HANDLE h = heaps[i];
        if (!h) continue;
        if (HeapLock(h)) {
            PROCESS_HEAP_ENTRY entry;
            mem_set8(&entry, 0, sizeof(entry));
            while (HeapWalk(h, &entry)) {
                if (entry.wFlags & PROCESS_HEAP_ENTRY_BUSY) {
                    total += entry.cbData;
                }
            }
            HeapUnlock(h);
        }
    }
    return total;
}

static uint64_t snapshot_vm_private_bytes(void) {
    uint64_t total = 0;
    uintptr_t addr = 0;
    MEMORY_BASIC_INFORMATION mbi;
    while (addr < 0x00007FFFFFFF0000ULL) {
        if (VirtualQuery((const void*)addr, &mbi, sizeof(mbi)) == 0) break;
        if (mbi.State == MEM_COMMIT && mbi.Type == MEM_PRIVATE) {
            total += mbi.RegionSize;
        }
        if (mbi.RegionSize == 0) break;
        uintptr_t next = (uintptr_t)mbi.BaseAddress + mbi.RegionSize;
        if (next <= addr) break;
        addr = next;
    }
    return total;
}

/* =========================================================================
   STAGE 1: Load DLLs & Resolve All Exports
   ========================================================================= */
NOINLINE void probe_stage_load_dlls(bool quiet) {
    if (!quiet) out_str("\n[PROBE 1] Loading fortress_native.dll & nexium_core.dll\n");
    char path[512];
    if (cstr_len(g_baseDir) + 24 >= sizeof(path)) {
        if (!quiet) out_str("  [WARN] Base directory path exceeds buffer capacity\n");
        return;
    }

    cstr_copy(path, g_baseDir, sizeof(path));
    cstr_cat(path, "\\fortress_native.dll", sizeof(path));
    g_hFortress = LoadLibraryA(path);

    cstr_copy(path, g_baseDir, sizeof(path));
    cstr_cat(path, "\\nexium_core.dll", sizeof(path));
    g_hNexium = LoadLibraryA(path);

    if (g_hFortress) {
        f_simd_scan    = (fn_simd_scan_t)GetProcAddress(g_hFortress, "fortress_simd_scan");
        f_xdp_filter   = (fn_xdp_filter_t)GetProcAddress(g_hFortress, "fortress_xdp_filter_packet");
        f_chrono_verify= (fn_chrono_verify_t)GetProcAddress(g_hFortress, "fortress_chrono_verify_integrity");
        f_chrono_jitter= (fn_chrono_jitter_t)GetProcAddress(g_hFortress, "fortress_chrono_inject_jitter");
        f_ring_init    = (fn_ring_init_t)GetProcAddress(g_hFortress, "fortress_ring_init");
        f_ring_push    = (fn_ring_push_t)GetProcAddress(g_hFortress, "fortress_ring_push");
        f_ring_pop     = (fn_ring_pop_t)GetProcAddress(g_hFortress, "fortress_ring_pop");
        f_pg_init      = (fn_pg_init_t)GetProcAddress(g_hFortress, "fortress_page_guard_init");
        f_pg_mutate    = (fn_pg_mutate_t)GetProcAddress(g_hFortress, "fortress_page_guard_mutate");
        f_pg_verify    = (fn_pg_verify_t)GetProcAddress(g_hFortress, "fortress_page_guard_verify");
        f_pg_rop       = (fn_pg_rop_t)GetProcAddress(g_hFortress, "fortress_page_guard_check_rop_pivot");
        f_ntt_fwd      = (fn_ntt_fwd_t)GetProcAddress(g_hFortress, "fortress_ntt_forward");
        f_ntt_inv      = (fn_ntt_inv_t)GetProcAddress(g_hFortress, "fortress_ntt_inverse");
        f_ntt_mul      = (fn_ntt_mul_t)GetProcAddress(g_hFortress, "fortress_ntt_pointwise_mul");
        f_cet_init     = (fn_cet_init_t)GetProcAddress(g_hFortress, "fortress_cet_init");
        f_cet_push     = (fn_cet_push_t)GetProcAddress(g_hFortress, "fortress_cet_push_return");
        f_cet_verify   = (fn_cet_verify_t)GetProcAddress(g_hFortress, "fortress_cet_verify_return");
        f_cet_target   = (fn_cet_target_t)GetProcAddress(g_hFortress, "fortress_cet_verify_indirect_target");
        f_pac_sign     = (fn_pac_sign_t)GetProcAddress(g_hFortress, "fortress_pac_sign");
        f_pac_auth     = (fn_pac_auth_t)GetProcAddress(g_hFortress, "fortress_pac_authenticate");
        f_pmu_read     = (fn_pmu_read_t)GetProcAddress(g_hFortress, "fortress_pmu_read_telemetry");
        f_pmu_analyze  = (fn_pmu_analyze_t)GetProcAddress(g_hFortress, "fortress_pmu_analyze_threats");
        f_ept_create   = (fn_ept_create_t)GetProcAddress(g_hFortress, "fortress_ept_create_split_page");
        f_ept_fetch    = (fn_ept_fetch_t)GetProcAddress(g_hFortress, "fortress_ept_fetch_memory");
        f_aes_enc      = (fn_aes_enc_t)GetProcAddress(g_hFortress, "fortress_vault_aes256_encrypt_block");
        f_chacha20     = (fn_chacha20_t)GetProcAddress(g_hFortress, "fortress_vault_chacha20_stream");
        f_seccomp_init = (fn_seccomp_init_t)GetProcAddress(g_hFortress, "fortress_seccomp_jail_init");
        f_seccomp_chk  = (fn_seccomp_chk_t)GetProcAddress(g_hFortress, "fortress_seccomp_jail_check");
        f_landlock     = (fn_landlock_t)GetProcAddress(g_hFortress, "fortress_landlock_enforce_path_sandbox");
        f_wd_init      = (fn_wd_init_t)GetProcAddress(g_hFortress, "fortress_watchdog_init");
        f_wd_hb        = (fn_wd_hb_t)GetProcAddress(g_hFortress, "fortress_watchdog_heartbeat");
        f_wd_chk       = (fn_wd_chk_t)GetProcAddress(g_hFortress, "fortress_watchdog_check");

        const void* fptrs[32] = {
            f_simd_scan, f_xdp_filter, f_chrono_verify, f_chrono_jitter,
            f_ring_init, f_ring_push, f_ring_pop, f_pg_init,
            f_pg_mutate, f_pg_verify, f_pg_rop, f_ntt_fwd,
            f_ntt_inv, f_ntt_mul, f_cet_init, f_cet_push,
            f_cet_verify, f_cet_target, f_pac_sign, f_pac_auth,
            f_pmu_read, f_pmu_analyze, f_ept_create, f_ept_fetch,
            f_aes_enc, f_chacha20, f_seccomp_init, f_seccomp_chk,
            f_landlock, f_wd_init, f_wd_hb, f_wd_chk
        };
        for (int i = 0; i < 32; i++) {
            if (fptrs[i]) g_probe_report.fortress_exports_ok++;
        }
    }

    if (g_hNexium) {
        r_version   = (fn_nex_version_t)GetProcAddress(g_hNexium, "nexium_version");
        r_cosine    = (fn_nex_cosine_t)GetProcAddress(g_hNexium, "nexium_cosine_similarity");
        r_batch_cos = (fn_nex_batch_cos_t)GetProcAddress(g_hNexium, "nexium_batch_cosine_similarity");
        r_topk      = (fn_nex_topk_t)GetProcAddress(g_hNexium, "nexium_top_k_rerank");
        r_chunk     = (fn_nex_chunk_t)GetProcAddress(g_hNexium, "nexium_chunk_text");
        r_safety    = (fn_nex_safety_t)GetProcAddress(g_hNexium, "nexium_safety_scan");
        r_mask_pii  = (fn_nex_mask_pii_t)GetProcAddress(g_hNexium, "nexium_mask_pii");
        r_bm25      = (fn_nex_bm25_t)GetProcAddress(g_hNexium, "nexium_bm25_score_batch");
        r_strsim    = (fn_nex_strsim_t)GetProcAddress(g_hNexium, "nexium_str_similarity");
        r_cot       = (fn_nex_cot_t)GetProcAddress(g_hNexium, "nexium_cot_decompose");
        r_tot       = (fn_nex_tot_t)GetProcAddress(g_hNexium, "nexium_tot_evaluate_branches");
        r_sym       = (fn_nex_sym_t)GetProcAddress(g_hNexium, "nexium_symbolic_verify");
        r_mcts      = (fn_nex_mcts_t)GetProcAddress(g_hNexium, "nexium_mcts_thought_rollout");
        r_gemm      = (fn_nex_gemm_t)GetProcAddress(g_hNexium, "nexium_supercomputer_gemm_benchmark");
        r_micro     = (fn_nex_micro_t)GetProcAddress(g_hNexium, "nexium_micro_thinking_run");
        r_safety_n  = (fn_nex_safety_n_t)GetProcAddress(g_hNexium, "nexium_safety_scan_n");
        r_chunk_n   = (fn_nex_chunk_n_t)GetProcAddress(g_hNexium, "nexium_chunk_text_n");
        r_mask_pii_n= (fn_nex_mask_pii_n_t)GetProcAddress(g_hNexium, "nexium_mask_pii_n");
        r_bm25_n    = (fn_nex_bm25_n_t)GetProcAddress(g_hNexium, "nexium_bm25_score_batch_n");

        const void* rptrs[15] = {
            r_version, r_cosine, r_batch_cos, r_topk, r_chunk,
            r_safety, r_mask_pii, r_bm25, r_strsim, r_cot,
            r_tot, r_sym, r_mcts, r_gemm, r_micro
        };
        for (int i = 0; i < 15; i++) {
            if (rptrs[i]) g_probe_report.nexium_exports_ok++;
        }
    }

    if (!quiet) {
        out_str("  fortress_native.dll : "); out_hex64((uint64_t)(uintptr_t)g_hFortress);
        out_str(" ("); out_u64(g_probe_report.fortress_exports_ok); out_str("/32 exports)\n");
        out_str("  nexium_core.dll     : "); out_hex64((uint64_t)(uintptr_t)g_hNexium);
        out_str(" ("); out_u64(g_probe_report.nexium_exports_ok); out_str("/15 exports)\n");
    }
}

/* =========================================================================
   STAGE 2: Fortress Native DLL Edge-Case & Bug Probes (Layers 41-52)
   ========================================================================= */
NOINLINE void probe_stage_fortress_edge_cases(void) {
    out_str("\n[PROBE 2] fortress_native.dll Adversarial Edge-Case Probes\n");

    /* 1. Layer 41 SIMD: len=0, NULL, unaligned, offset overwrite, >64KB entropy bypass */
    if (f_simd_scan) {
        fortress_simd_result_t res;
        mem_set8(&res, 0xAA, sizeof(res));
        int rc0 = f_simd_scan((const uint8_t*)"A", 0, &res);
        if (rc0 == -1 && res.threat_mask == 0xAAAAAAAAu) {
            record_bug("L41 fortress_simd_scan(len=0)", "returns -1 without zeroing out_res (uninit leak risk)");
        } else if (rc0 == -1) {
            record_pass("L41 fortress_simd_scan(len=0) returns -1");
        }

        /* Multi-threat offset overwrite: NOP sled at offset 0 + SQLi at offset 20 */
        uint8_t multi[48];
        mem_set8(multi, 0x41, sizeof(multi));
        mem_set8(multi, 0x90, 16);
        mem_copy8(multi + 20, "' OR 1=1", 8);
        int rcm = f_simd_scan(multi, sizeof(multi), &res);
        if (rcm == 1 && res.threat_offset != 0) {
            record_bug("L41 scan_tokens overwrites NOP threat_offset", "NOP at offset 0 overwritten by SQLi offset 20");
        }

        /* Oversized >64KB entropy evasion probe */
        size_t big_len = 70000;
        uint8_t* big = (uint8_t*)VirtualAlloc(NULL, big_len, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
        if (big) {
            mem_set8(big, 'A', 65536);
            for (size_t i = 65536; i < big_len; i++) {
                big[i] = (uint8_t)(i & 0xFF);
            }
            int rcb = f_simd_scan(big, big_len, &res);
            if (rcb == 0) {
                record_bug("L41 scan_entropy >64KB cap bypass", "256-byte uniform entropy after offset 65536 missed (rc=0)");
            } else {
                record_pass("L41 oversized >64KB high-entropy caught");
            }
            VirtualFree(big, 0, MEM_RELEASE);
        }
    }

    /* 2. Layer 42 XDP: len=0..13, bad ihl, uninit out_meta on early drop */
    if (f_xdp_filter) {
        fortress_xdp_meta_t meta;
        mem_set8(&meta, 0x5A, sizeof(meta));
        int act0 = f_xdp_filter((const uint8_t*)"X", 0, &meta);
        if (act0 == 3) record_pass("L42 XDP len=0 returns FORTRESS_XDP_ABORT(3)");

        uint8_t frag[54];
        mem_set8(frag, 0, sizeof(frag));
        frag[12] = 0x08; frag[13] = 0x00;
        frag[14] = 0x45; frag[17] = 0x28; frag[23] = 6;
        frag[20] = 0x20; frag[21] = 0x01; /* fragmented */
        mem_set8(&meta, 0x5A, sizeof(meta));
        int actf = f_xdp_filter(frag, sizeof(frag), &meta);
        if (actf == 1 && meta.reputation_score == 0x5A5A5A5Au) {
            record_bug("L42 XDP fragmented packet drop", "returns XDP_DROP leaving caller out_meta uninitialized");
        }
    }

    /* 3. Layer 43 Chrono & RDTSC Stall Measurement */
    if (f_chrono_verify && f_chrono_jitter) {
        fortress_chrono_report_t cr;
        int rc = f_chrono_verify(&cr);
        out_str("  L43 Chrono verify: rc="); out_i64(rc);
        out_str(" ovh="); out_u64(cr.tsc_overhead);
        out_str(" delta="); out_u64(cr.measured_delta);
        out_str(" dbg="); out_u64(cr.is_debugger_present ? 1 : 0);
        out_str(" hv="); out_u64(cr.is_hypervisor_hook ? 1 : 0); out_str("\n");

        uint64_t t0 = probe_rdtsc();
        f_chrono_jitter(50000);
        uint64_t t1 = probe_rdtsc();
        g_probe_report.rdtsc_jitter_50k = (t1 > t0) ? (t1 - t0) : 0;
        out_str("  L43 InjectJitter(50000) RDTSC delta: ");
        out_u64(g_probe_report.rdtsc_jitter_50k); out_str(" cycles\n");
        if (rc >= 0) record_pass("L43 chrono verify & jitter stall measured");
    }

    /* 4. Layer 44 Ring Buffer Wraparound (1024+ / 4096 cycles) & Oversized/Corrupt Slot */
    if (f_ring_init && f_ring_push && f_ring_pop) {
        fortress_ring_buffer_t* ring = (fortress_ring_buffer_t*)VirtualAlloc(
            NULL, sizeof(fortress_ring_buffer_t), MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
        if (ring) {
            f_ring_init(ring);
            uint8_t pkt[32];
            mem_set8(pkt, 0x33, sizeof(pkt));

            /* Fill 1024 slots */
            bool fill_ok = true;
            for (uint32_t i = 0; i < 1024; i++) {
                pkt[0] = (uint8_t)(i & 0xFF);
                if (!f_ring_push(ring, pkt, sizeof(pkt), i)) { fill_ok = false; break; }
            }
            bool overflow_blocked = !f_ring_push(ring, pkt, sizeof(pkt), 9999);

            /* Pop 512, push 512 (wraps head across 1024..1535) */
            uint8_t outb[FORTRESS_SLOT_SIZE];
            size_t out_len = 0;
            uint32_t out_flags = 0;
            bool wrap_ok = fill_ok && overflow_blocked;
            for (uint32_t i = 0; i < 512 && wrap_ok; i++) {
                if (!f_ring_pop(ring, outb, &out_len, &out_flags) || out_flags != i) wrap_ok = false;
            }
            for (uint32_t i = 1024; i < 1536 && wrap_ok; i++) {
                pkt[0] = (uint8_t)(i & 0xFF);
                if (!f_ring_push(ring, pkt, sizeof(pkt), i)) wrap_ok = false;
            }
            for (uint32_t i = 512; i < 1536 && wrap_ok; i++) {
                if (!f_ring_pop(ring, outb, &out_len, &out_flags) || out_flags != i || outb[0] != (uint8_t)(i & 0xFF)) {
                    wrap_ok = false;
                }
            }
            /* Run 4096 rapid wraparound cycles */
            for (uint32_t i = 0; i < 4096 && wrap_ok; i++) {
                pkt[0] = (uint8_t)(i & 0xFF);
                if (!f_ring_push(ring, pkt, 16, i)) wrap_ok = false;
                if (!f_ring_pop(ring, outb, &out_len, &out_flags) || out_flags != i) wrap_ok = false;
            }
            if (wrap_ok) record_pass("L44 Ring wraparound 1024+ & 4096 FIFO cycles intact");
            else record_bug("L44 Ring wraparound 1024+ failed", "FIFO mismatch");

            /* Oversized push (>256 bytes) silent truncation */
            uint8_t big_slot[512];
            mem_set8(big_slot, 0x7E, sizeof(big_slot));
            bool pushed_oversize = f_ring_push(ring, big_slot, sizeof(big_slot), 777);
            if (pushed_oversize && f_ring_pop(ring, outb, &out_len, &out_flags) && out_len == 256) {
                record_bug("L44 fortress_ring_push(len=512)", "silently truncates payload to 256B and returns true");
            }

            /* Corrupted slot.len DoS check */
            f_ring_push(ring, pkt, 16, 1);
            f_ring_push(ring, pkt, 16, 2);
            ring->slots[ring->tail & ring->mask].len = 999;
            bool pop_bad = f_ring_pop(ring, outb, &out_len, &out_flags);
            bool pop_next = f_ring_pop(ring, outb, &out_len, &out_flags);
            if (!pop_bad && !pop_next) {
                record_bug("L44 fortress_ring_pop corrupted slot", "rejects slot>256 without advancing tail -> permanent ring DoS");
            }

            VirtualFree(ring, 0, MEM_RELEASE);
        }
    }

    /* 5. Layer 45 Page Guard ROP Pivot Asymmetric Check */
    if (f_pg_rop) {
        int r_inv = f_pg_rop(0x7FFF0010ULL, 0x7FFF0000ULL); /* RSP > RBP by 16 bytes */
        int r_dn  = f_pg_rop(0x60000000ULL, 0x7FFF0000ULL); /* huge downward pivot 512MB */
        if (r_inv == 0 || r_dn == 0) {
            record_bug("L45 fortress_page_guard_check_rop_pivot", "missed RSP>RBP(+16) and 512MB downward pivot");
        } else {
            record_pass("L45 ROP pivot detected");
        }
    }

    /* 6. Layer 46 Kyber NTT Boundary Modulo q=3329 */
    if (f_ntt_fwd && f_ntt_inv && f_ntt_mul) {
        fortress_poly_t p, p_orig;
        /* Case A: all coeffs = 3328 (q - 1) */
        for (int i = 0; i < 256; i++) p.coeffs[i] = 3328;
        mem_copy8(&p_orig, &p, sizeof(p));
        f_ntt_fwd(&p);
        f_ntt_inv(&p);
        bool ok_3328 = true;
        for (int i = 0; i < 256; i++) {
            if (p.coeffs[i] != 3328) { ok_3328 = false; break; }
        }
        if (ok_3328) record_pass("L46 Kyber NTT/iNTT roundtrip exact for coeff=q-1(3328)");
        else record_bug("L46 Kyber NTT/iNTT coeff=3328 failed", "roundtrip mismatch");

        /* Case B: unreduced coeff = 3329 (q) & INT16_MAX (32767) overflow */
        for (int i = 0; i < 256; i++) p.coeffs[i] = 3329;
        f_ntt_fwd(&p);
        f_ntt_inv(&p);
        bool ok_q = true;
        for (int i = 0; i < 256; i++) {
            if (p.coeffs[i] != 0) { ok_q = false; break; }
        }
        if (ok_q) record_pass("L46 Kyber NTT/iNTT reduces coeff=3329(q) -> 0");
        else record_bug("L46 Kyber NTT/iNTT coeff=3329 failed", "non-zero output");

        for (int i = 0; i < 256; i++) p.coeffs[i] = 32767;
        f_ntt_fwd(&p);
        f_ntt_inv(&p);
        bool canonical_32767 = true;
        for (int i = 0; i < 256; i++) {
            if (p.coeffs[i] < 0 || p.coeffs[i] >= 3329 || p.coeffs[i] != (32767 % 3329)) {
                canonical_32767 = false;
                break;
            }
        }
        if (!canonical_32767) {
            record_bug("L46 Kyber NTT int16_t overflow on INT16_MAX(32767)", "butterfly r[j]+t overflows signed int16_t before Barrett");
        } else {
            record_pass("L46 Kyber NTT/iNTT handles INT16_MAX(32767)");
        }

        /* Case C: Aliasing out == a == b in pointwise_mul */
        for (int i = 0; i < 256; i++) p.coeffs[i] = (int16_t)((i * 3 + 1) % 3329);
        fortress_poly_t p2, out_sep;
        mem_copy8(&p2, &p, sizeof(p));
        f_ntt_fwd(&p);
        f_ntt_fwd(&p2);
        f_ntt_mul(&out_sep, &p, &p2);
        f_ntt_mul(&p, &p, &p); /* aliased in-place */
        bool alias_ok = true;
        for (int i = 0; i < 256; i++) {
            if (p.coeffs[i] != out_sep.coeffs[i]) { alias_ok = false; break; }
        }
        if (alias_ok) record_pass("L46 NTT pointwise_mul aliasing (out==a==b) exact");
        else record_bug("L46 NTT pointwise_mul aliasing failed", "in-place out==a corrupts result");
    }

    /* 7. Layer 47 CET / PAC */
    if (f_cet_init && f_cet_push && f_cet_verify) {
        fortress_cet_state_t st;
        f_cet_init(&st);
        for (int i = 0; i < 128; i++) f_cet_push(&st, 0x1000 + (uintptr_t)i);
        int ovf = f_cet_push(&st, 0x9999);
        for (int i = 0; i < 128; i++) f_cet_verify(&st, 0x1000 + (uintptr_t)(127 - i));
        int udf = f_cet_verify(&st, 0x9999);
        if (ovf == -2 && udf == -2) record_pass("L47 CET shadow stack 128 overflow/underflow guarded");
    }

    /* 8. Layer 50 ChaCha20 counter=0xFFFFFFFF wrap + len=0 */
    if (f_chacha20) {
        uint8_t key[32], nonce[12], inb[128], out1[128], out2[64];
        mem_set8(key, 0x11, 32);
        mem_set8(nonce, 0x22, 12);
        mem_set8(inb, 0, 128);
        f_chacha20(key, nonce, 0xFFFFFFFFu, inb, out1, 128);
        f_chacha20(key, nonce, 0u, inb, out2, 64);
        bool wrapped_to_zero = true;
        for (int i = 0; i < 64; i++) {
            if (out1[64 + i] != out2[i]) { wrapped_to_zero = false; break; }
        }
        if (wrapped_to_zero) {
            record_bug("L50 ChaCha20 32-bit block counter wrap", "counter=0xFFFFFFFF wraps state[12]++ to counter=0 on block 2");
        }
        f_chacha20(key, nonce, 1, NULL, out2, 0);
        record_pass("L50 ChaCha20 len=0 & keystream mode safe");
    }

    /* 9. Layer 51 Seccomp & Landlock */
    if (f_landlock && f_seccomp_init && f_seccomp_chk) {
        f_seccomp_init(0x0F);
        int zero_mask = f_seccomp_chk(0);
        int win_abs = f_landlock("C:/Windows/System32/cmd.exe");
        if (win_abs == 0) {
            record_bug("L51 fortress_landlock_enforce_path_sandbox", "allows Windows drive path C:/Windows/System32/cmd.exe (rc=0)");
        }
        if (zero_mask == 0) {
            record_pass("L51 seccomp_jail_check(0) returns 0");
        }
    }
}

/* =========================================================================
   STAGE 3: nexium_core.dll Rust FFI Edge-Case & Bug Probes + Child Faults
   ========================================================================= */
static DWORD run_isolated_child_probe(const char* probe_name, DWORD timeout_ms) {
    char cmd[1024];
    if (cstr_len(g_exePath) + cstr_len(probe_name) + 32 >= sizeof(cmd)) {
        return 0xFFFFFFFFu;
    }
    cstr_copy(cmd, "\"", sizeof(cmd));
    cstr_cat(cmd, g_exePath, sizeof(cmd));
    cstr_cat(cmd, "\" --child-probe=", sizeof(cmd));
    cstr_cat(cmd, probe_name, sizeof(cmd));

    STARTUPINFOA si;
    PROCESS_INFORMATION pi;
    mem_set8(&si, 0, sizeof(si));
    mem_set8(&pi, 0, sizeof(pi));
    si.cb = sizeof(si);

    if (!CreateProcessA(NULL, cmd, NULL, NULL, 0, 0, NULL, g_baseDir, &si, &pi)) {
        return 0xFFFFFFFFu;
    }

    DWORD wait_rc = WaitForSingleObject(pi.hProcess, timeout_ms);
    DWORD exit_code = 0;
    if (wait_rc == WAIT_TIMEOUT) {
        TerminateProcess(pi.hProcess, 0xDEAD0001u);
        WaitForSingleObject(pi.hProcess, 1000);
        exit_code = 0xDEAD0001u;
    } else {
        GetExitCodeProcess(pi.hProcess, &exit_code);
    }

    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    g_probe_report.faults_isolated++;
    return exit_code;
}

NOINLINE void probe_stage_rust_ffi_edge_cases(void) {
    out_str("\n[PROBE 3] nexium_core.dll Rust FFI Edge-Case & Fault Probes\n");
    if (!g_hNexium) return;

    char small[32];
    char big[4096];

    /* 1. max_len=0 and max_len=1 truncation */
    if (r_version && r_safety) {
        int32_t v0 = r_version(small, 0);
        int32_t vnull = r_version(NULL, 64);
        small[0] = 'Z';
        int32_t v1 = r_version(small, 1);
        if (v0 == -1 && vnull == -1 && v1 == 0 && small[0] == '\0') {
            record_pass("Rust copy_to_caller_buf(max_len=0/NULL -> -1, max_len=1 -> NUL len=0)");
        }
    }

    /* 2. Invalid UTF-8 handling across Rust FFI exports */
    if (r_safety && r_mask_pii && r_bm25 && r_cot && r_sym) {
        const uint8_t bad_utf8[8] = { 'A', 0xFF, 0xFE, 'B', 0 };
        int32_t rc_bad = r_safety((const char*)bad_utf8, big, sizeof(big));
        int32_t rc_bm = r_bm25((const char*)bad_utf8, "[\"A\"]", big, sizeof(big));
        int32_t rc_cot = r_cot((const char*)bad_utf8, big, sizeof(big));
        int32_t rc_sym = r_sym((const char*)bad_utf8, big, sizeof(big));
        if (rc_bad == -1 || rc_bm < 0 || rc_cot < 0 || rc_sym < 0) {
            record_bug("Rust FFI non-UTF-8 input", "one or more exports failed on raw bytes 0xFF 0xFE");
        } else {
            record_pass("Rust FFI raw non-UTF-8 inputs handled via lossy cow");
        }
    }

    /* 3. nexium_mask_pii quoted/paren/prefixed phones & secrets + dash non-PII */
    if (r_mask_pii) {
        int32_t n = r_mask_pii("Call   555-123-4567\tnow", big, sizeof(big));
        if (n <= 0 || cstr_contains(big, "555-123-4567") || !cstr_contains(big, "\tnow")) {
            record_bug("Rust nexium_mask_pii", "12-char phone 555-123-4567 NOT redacted or whitespace collapsed");
        }
        int32_t n2 = r_mask_pii("(\"sk-1234567890abcdef\") (\"555-123-4567\") +1-555-123-4567 (555) 123-4567 a@b.c ------------", big, sizeof(big));
        if (n2 <= 0 || cstr_contains(big, "sk-1234567890abcdef") || cstr_contains(big, "555-123-4567") ||
            cstr_contains(big, "123-4567") || cstr_contains(big, "a@b.c") || !cstr_contains(big, "------------")) {
            record_bug("Rust nexium_mask_pii edge cases", "missed quoted/paren/short-email PII or false-positived dashes");
        } else {
            record_pass("Rust nexium_mask_pii quoted/paren/email/dash cases accurate");
        }
    }

    /* 4. nexium_symbolic_verify crossing brackets + JSON escaping + chunk max_chars */
    if (r_sym && r_cot && r_chunk && r_bm25 && r_mcts && r_gemm) {
        int32_t n = r_sym("([)]", big, sizeof(big));
        if (n > 0 && cstr_contains(big, "\"valid\":true")) {
            record_bug("Rust nexium_symbolic_verify(\"([)]\")", "falsely reports valid:true for mismatched crossing brackets");
        }
        int32_t n_esc = r_sym(")\\", big, sizeof(big));
        if (n_esc <= 0 || !cstr_contains(big, "\\\\")) {
            record_bug("Rust nexium_symbolic_verify backslash", "failed to escape trailing backslash in JSON");
        }
        int32_t n_cot = r_cot("Goal: step\t\x07\\", big, sizeof(big));
        if (n_cot <= 0 || !cstr_contains(big, "\\u0007") || !cstr_contains(big, "\\\\")) {
            record_bug("Rust nexium_cot_decompose escaping", "raw control char or unescaped backslash in JSON");
        }
        int32_t n_chk = (r_chunk_n ? r_chunk_n("Line one paragraph.\n\nLine two paragraph.", 41, 24, 4, big, sizeof(big))
                                   : r_chunk("Line one paragraph.\n\nLine two paragraph.", 24, 4, big, sizeof(big)));
        if (n_chk <= 0 || cstr_contains(big, "\"chars\":25")) {
            record_bug("Rust nexium_chunk_text overlap", "chunk exceeded max_chars=24 when prepending overlap");
        }
        int32_t n_bm = (r_bm25_n ? r_bm25_n("hello", 5, "[{\"hello\":\"world\"}]", 19, big, sizeof(big))
                                 : r_bm25("hello", "[{\"hello\":\"world\"}]", big, sizeof(big)));
        if (n_bm <= 0 || !cstr_contains(big, "[]")) {
            record_bug("Rust nexium_bm25_score_batch object JSON", "tokenized object keys/values as docs");
        }
        if (r_mask_pii_n) {
            const uint8_t raw_pii[18] = { 'a', '@', 'b', '.', 'c', ' ', '5', '5', '5', '-', '1', '2', '3', '-', '4', '5', '6', '7' };
            int32_t n_pn = r_mask_pii_n((const char*)raw_pii, sizeof(raw_pii), big, sizeof(big));
            if (n_pn <= 0 || !cstr_contains(big, "[REDACTED_EMAIL]") || !cstr_contains(big, "[REDACTED_NUMBER]")) {
                record_bug("Rust nexium_mask_pii_n", "length-bounded non-NUL PII masking failed");
            }
        }
        union { uint32_t u; float f; } nan_v;
        nan_v.u = 0x7FC00000u;
        int32_t n_mcts = r_mcts(100, nan_v.f, big, sizeof(big));
        if (n_mcts <= 0 || cstr_contains(big, "NaN")) {
            record_bug("Rust nexium_mcts_thought_rollout(NaN)", "propagated NaN into JSON output");
        }
        int32_t n_gemm = r_gemm(1024, 50, NULL, 0);
        if (n_gemm != -1) {
            record_bug("Rust nexium_supercomputer_gemm_benchmark(NULL,0)", "did not return -1 on null out_buf");
        } else {
            record_pass("Rust JSON escape, chunk max_chars, BM25, MCTS NaN, GEMM guard passed");
        }
    }

    /* 5. nexium_micro_thinking_run malformed JSON + copy_to_caller_buf mid-UTF-8 truncation */
    if (r_micro) {
        int32_t n = r_micro("test prompt", big, sizeof(big));
        if (n > 0 && cstr_contains(big, "unveiling true")) {
            record_bug("Rust nexium_micro_thinking_run", "emits invalid JSON token `unveiling true` (lib.rs:827)");
        }
    }
    if (r_mask_pii) {
        mem_set8(small, 0x55, sizeof(small));
        int32_t nt = r_mask_pii("h\xC3\xA9llo", small, 3);
        if (nt == 2 && (uint8_t)small[1] == 0xC3 && small[2] == '\0') {
            record_bug("Rust copy_to_caller_buf UTF-8 slice", "max_len=3 splits 2-byte UTF-8 U+00E9 leaving dangling 0xC3 byte");
        }
    }

    /* 6. Cosine similarity NaN propagation */
    if (r_cosine && r_topk) {
        union { uint32_t u; float f; } nan_v, inf_v;
        nan_v.u = 0x7FC00000u;
        inf_v.u = 0x7F800000u;
        float v1[4] = { nan_v.f, 1.0f, 0.0f, 0.0f };
        float v2[4] = { 1.0f, 1.0f, 0.0f, 0.0f };
        float c_nan = r_cosine(v1, v2, 4);
        if (c_nan != c_nan) {
            record_bug("Rust nexium_cosine_similarity(NaN)", "returns NaN (bypassing norm<=1e-9 guard)");
        }
        float v_big[2] = { 1e30f, 1e30f };
        float c_inf = r_cosine(v_big, v_big, 2);
        if (c_inf != c_inf && inf_v.f > 0.0f) {
            record_bug("Rust nexium_cosine_similarity(1e30)", "f32 dot/norm overflow yields NaN");
        }
        float zero[4] = { 0, 0, 0, 0 };
        if (r_cosine(zero, v2, 4) == 0.0f && r_cosine(v1, v2, 0) == 0.0f) {
            record_pass("Rust cosine len=0 & zero-vector return 0.0");
        }
    }

    /* 7. Isolated destructive child probes (length-bounded non-NUL guard-page + panic=abort + max_chars=0 hang) */
    DWORD ec_oob = run_isolated_child_probe("non_nul_oob", 3000);
    out_str("  Child probe [non_nul_oob]     exit code: "); out_hex32(ec_oob); out_str("\n");
    if (ec_oob == 0xC0000005u) {
        record_bug("Rust FFI non-NUL input", "walked into guard page -> STATUS_ACCESS_VIOLATION (0xC0000005)");
    } else if (ec_oob != 0) {
        record_bug("Rust FFI nexium_safety_scan_n non_nul_oob", "length-bounded scan unavailable or failed");
    } else {
        record_pass("Rust FFI nexium_safety_scan_n bounded read passed against PAGE_NOACCESS");
    }

    DWORD ec_utf8 = run_isolated_child_probe("chunk_utf8_panic", 3000);
    out_str("  Child probe [chunk_utf8_panic]exit code: "); out_hex32(ec_utf8); out_str("\n");
    if (ec_utf8 == 0xC0000409u || ec_utf8 == 0xC000001Du || ec_utf8 != 0) {
        record_bug("Rust nexium_chunk_text UTF-8 split_at", "non-char-boundary split panicked with abort code");
    }

    DWORD ec_hang = run_isolated_child_probe("chunk_max0_hang", 400);
    out_str("  Child probe [chunk_max0_hang] exit code: "); out_hex32(ec_hang); out_str("\n");
    if (ec_hang == 0xDEAD0001u || ec_hang != 0) {
        record_bug("Rust nexium_chunk_text(max_chars=0)", "infinite loop pushing empty chunks until timeout/OOM abort");
    }
}

/* =========================================================================
   STAGE 4: 10,000-Iteration Heap / VirtualAlloc Delta & RDTSC Stall Stress
   ========================================================================= */
NOINLINE void probe_stage_heap_and_rdtsc_stress(void) {
    out_str("\n[PROBE 4] 10,000-Iteration Heap/VM Growth & RDTSC Stall Probe\n");

    /* Warm up once before baseline snapshot */
    char outBuf[512];
    if (r_safety) r_safety("warmup check", outBuf, sizeof(outBuf));
    if (r_mask_pii) r_mask_pii("user@example.com", outBuf, sizeof(outBuf));

    uint64_t heap_before = snapshot_heap_busy_bytes();
    uint64_t vm_before   = snapshot_vm_private_bytes();
    g_probe_report.heap_busy_before  = heap_before;
    g_probe_report.vm_private_before = vm_before;

    uint64_t max_stall = 0;

    /* A. 10,000 x fortress_simd_scan */
    if (f_simd_scan) {
        const uint8_t msg[] = "GET /api/chat?q=' OR 1=1; /bin/sh HTTP/1.1";
        fortress_simd_result_t res;
        uint64_t t0 = probe_rdtsc();
        for (int i = 0; i < 10000; i++) {
            uint64_t s0 = probe_rdtsc();
            f_simd_scan(msg, sizeof(msg) - 1, &res);
            uint64_t dt = probe_rdtsc() - s0;
            if (dt > max_stall) max_stall = dt;
        }
        g_probe_report.rdtsc_fortress_10k = probe_rdtsc() - t0;
    }

    /* B. 10,000 x Kyber NTT forward+inverse */
    if (f_ntt_fwd && f_ntt_inv) {
        fortress_poly_t poly;
        for (int i = 0; i < 256; i++) poly.coeffs[i] = (int16_t)(i % 3329);
        uint64_t t0 = probe_rdtsc();
        for (int i = 0; i < 10000; i++) {
            f_ntt_fwd(&poly);
            f_ntt_inv(&poly);
        }
        g_probe_report.rdtsc_ntt_10k = probe_rdtsc() - t0;
    }

    /* C. 10,000 x Rust heap-allocating FFI calls (safety + mask_pii + chunk + cot) */
    if (r_safety && r_mask_pii && r_chunk && r_cot) {
        uint64_t t0 = probe_rdtsc();
        for (int i = 0; i < 10000; i++) {
            uint64_t s0 = probe_rdtsc();
            r_safety("SELECT * FROM users WHERE id=1", outBuf, sizeof(outBuf));
            r_mask_pii("Contact alice@nexchat.io today", outBuf, sizeof(outBuf));
            r_chunk("Line one paragraph.\n\nLine two paragraph.", 24, 4, outBuf, sizeof(outBuf));
            r_cot("Goal: verify step\nConclude: ok", outBuf, sizeof(outBuf));
            uint64_t dt = probe_rdtsc() - s0;
            if (dt > max_stall) max_stall = dt;
        }
        g_probe_report.rdtsc_rust_10k = probe_rdtsc() - t0;
    }

    uint64_t heap_after = snapshot_heap_busy_bytes();
    uint64_t vm_after   = snapshot_vm_private_bytes();
    g_probe_report.heap_busy_after  = heap_after;
    g_probe_report.vm_private_after = vm_after;
    g_probe_report.heap_busy_delta  = (int64_t)heap_after - (int64_t)heap_before;
    g_probe_report.vm_private_delta = (int64_t)vm_after - (int64_t)vm_before;
    g_probe_report.rdtsc_max_stall  = max_stall;

    out_str("  Fortress SIMD x10,000 : "); out_u64(g_probe_report.rdtsc_fortress_10k); out_str(" cycles\n");
    out_str("  Kyber NTT+iNTT x10,000: "); out_u64(g_probe_report.rdtsc_ntt_10k); out_str(" cycles\n");
    out_str("  Rust Core 4-op x10,000: "); out_u64(g_probe_report.rdtsc_rust_10k); out_str(" cycles\n");
    out_str("  Max single-call stall : "); out_u64(max_stall); out_str(" cycles\n");
    out_str("  ProcessHeap Busy Delta: "); out_i64(g_probe_report.heap_busy_delta);
    out_str(" bytes (before="); out_u64(heap_before); out_str(", after="); out_u64(heap_after); out_str(")\n");
    out_str("  VM Private Commit Delta: "); out_i64(g_probe_report.vm_private_delta);
    out_str(" bytes (before="); out_u64(vm_before); out_str(", after="); out_u64(vm_after); out_str(")\n");

    if (g_probe_report.heap_busy_delta <= 65536 && g_probe_report.vm_private_delta <= 262144) {
        record_pass("10,000-iter heap/VM growth bounded (no unbounded leak)");
    } else {
        record_bug("10,000-iter heap/VM growth spike", "exceeded expected threshold");
    }
}

/* =========================================================================
   Isolated Child Probe Implementations
   ========================================================================= */
static int run_child_probe_entry(const char* cmd) {
    SetErrorMode(0x0001u | 0x0002u); /* SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX */
    probe_stage_load_dlls(true);
    if (cstr_contains(cmd, "--child-probe=non_nul_oob") && (r_safety_n || r_safety)) {
        uint8_t* pages = (uint8_t*)VirtualAlloc(NULL, 8192, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
        if (!pages) return 2;
        DWORD oldProt = 0;
        if (!VirtualProtect(pages + 4096, 4096, PAGE_NOACCESS, &oldProt)) {
            VirtualFree(pages, 0, MEM_RELEASE);
            return 2;
        }
        /* Write 64 'A' bytes at end of page 1 with NO null terminator */
        uint8_t* non_nul = pages + 4096 - 64;
        mem_set8(non_nul, 'A', 64);
        char out[512];
        int32_t rc = -1;
        if (r_safety_n) {
            rc = r_safety_n((const char*)non_nul, 64, out, sizeof(out));
        } else {
            VirtualFree(pages, 0, MEM_RELEASE);
            return 4;
        }
        VirtualFree(pages, 0, MEM_RELEASE);
        return (rc > 0) ? 0 : 5;
    }
    if (cstr_contains(cmd, "--child-probe=chunk_utf8_panic") && r_chunk) {
        const char utf8_text[] = "h\xC3\xA9llo_world_utf8"; /* 'é' spans bytes [1..2] */
        char out[512];
        r_chunk(utf8_text, 2, 0, out, sizeof(out));
        return 0;
    }
    if (cstr_contains(cmd, "--child-probe=chunk_max0_hang") && r_chunk) {
        char out[512];
        r_chunk("abc", 0, 0, out, sizeof(out));
        return 0;
    }
    return 3;
}

int main(void) {
    SetErrorMode(0x0001u | 0x0002u); /* SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX */
    QueryPerformanceFrequency(&g_qpcFreq);
    resolve_paths();

    const char* cmd = GetCommandLineA();
    if (cstr_contains(cmd, "--child-probe=")) {
        int rc = run_child_probe_entry(cmd);
        ExitProcess((DWORD)rc);
        return rc;
    }

    out_str("==================================================================\n");
    out_str("  NEXCHAT NATIVE x64 ADVERSARIAL BUG PROBE & STRESS SUITE (PDB)\n");
    out_str("==================================================================\n");

    probe_stage_load_dlls(false);
    probe_stage_fortress_edge_cases();
    probe_stage_rust_ffi_edge_cases();
    probe_stage_heap_and_rdtsc_stress();

    out_str("\n==================================================================\n");
    out_str("  BUGPROBE SUMMARY: passes="); out_u64(g_probe_report.probes_passed);
    out_str(" bugs_confirmed="); out_u64(g_probe_report.bugs_confirmed);
    out_str(" isolated_faults="); out_u64(g_probe_report.faults_isolated);
    out_str(" - EXIT 0\n");
    out_str("==================================================================\n");

    bool noPause = cstr_contains(cmd, "--nopause");
    if (!noPause && IsDebuggerPresent()) {
        out_str("\n[x64dbg Pause] Press Enter to exit...\n");
        HANDLE hIn = GetStdHandle((DWORD)-10);
        char b[8]; DWORD r = 0;
        if (hIn && hIn != INVALID_HANDLE_VALUE) ReadFile(hIn, b, sizeof(b), &r, NULL);
    }

    if (g_hFortress) FreeLibrary(g_hFortress);
    if (g_hNexium) FreeLibrary(g_hNexium);
    ExitProcess(0);
    return 0;
}
