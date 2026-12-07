/**
 * NEXCHAT NATIVE x86 (32-bit / WOW64) HOST & LOW-LEVEL DIAGNOSTIC HARNESS
 * Compiled with Clang (i686-pc-windows-msvc) + CodeView PDB symbols for x32dbg.
 *
 * Verifies in 32-bit x86 machine code:
 *  1. WOW64 detection + FS:[0x18] TEB / FS:[0x30] PEB inspection & RDTSC baseline
 *  2. Pointer-width, size_t, VA bounds, and 32-bit alignment mask checks
 *  3. 32-bit Win32 ProcessHeap (HeapAlloc/HeapFree) & W^X VirtualAlloc canary
 *  4. MemoryArena 64-byte alignment, unused slack, and 32-bit integer overflow/edge checks
 *  5. Web UI dist/ payload footprint scan (full 64-bit file size accumulation)
 *
 * Flags:
 *   --audit     Run all diagnostics and exit cleanly (default)
 *   --pause     Wait for Enter before exiting
 *   --nopause   Never wait before exiting
 */

#include <stddef.h>
#include <stdint.h>
#include <stdbool.h>

#define NOINLINE __attribute__((noinline))

_Static_assert(sizeof(void *) == 4, "Expected 32-bit pointer width");
_Static_assert(sizeof(size_t) == 4, "Expected 32-bit size_t width");
_Static_assert(sizeof(uintptr_t) == 4, "Expected 32-bit uintptr_t width");

/* =========================================================================
   Minimal Win32 x86 API Declarations (Zero external CRT dependencies)
   ========================================================================= */
typedef void *HANDLE;
typedef void *HMODULE;
typedef const char *LPCSTR;
typedef char *LPSTR;
typedef unsigned long DWORD;
typedef uint16_t WORD;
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
    WORD wProcessorArchitecture;
    WORD wReserved;
    DWORD dwPageSize;
    void *lpMinimumApplicationAddress;
    void *lpMaximumApplicationAddress;
    DWORD dwActiveProcessorMask;
    DWORD dwNumberOfProcessors;
    DWORD dwProcessorType;
    DWORD dwAllocationGranularity;
    WORD wProcessorLevel;
    WORD wProcessorRevision;
} SYSTEM_INFO;

__declspec(dllimport) HANDLE __stdcall GetStdHandle(DWORD nStdHandle);
__declspec(dllimport) BOOL __stdcall WriteFile(HANDLE hFile, const void *lpBuffer, DWORD nNumberOfBytesToWrite, DWORD *lpNumberOfBytesWritten, void *lpOverlapped);
__declspec(dllimport) BOOL __stdcall ReadFile(HANDLE hFile, void *lpBuffer, DWORD nNumberOfBytesToRead, DWORD *lpNumberOfBytesRead, void *lpOverlapped);
__declspec(dllimport) LPSTR __stdcall GetCommandLineA(void);
__declspec(dllimport) DWORD __stdcall GetModuleFileNameA(HMODULE hModule, LPSTR lpFilename, DWORD nSize);
__declspec(dllimport) HMODULE __stdcall GetModuleHandleA(LPCSTR lpModuleName);
__declspec(dllimport) DWORD __stdcall GetLastError(void);
__declspec(dllimport) BOOL __stdcall IsDebuggerPresent(void);
__declspec(dllimport) BOOL __stdcall CheckRemoteDebuggerPresent(HANDLE hProcess, BOOL *pbDebuggerPresent);
__declspec(dllimport) BOOL __stdcall IsWow64Process(HANDLE hProcess, BOOL *Wow64Process);
__declspec(dllimport) HANDLE __stdcall GetCurrentProcess(void);
__declspec(dllimport) DWORD __stdcall GetCurrentProcessId(void);
__declspec(dllimport) void *__stdcall VirtualAlloc(void *lpAddress, SIZE_T dwSize, DWORD flAllocationType, DWORD flProtect);
__declspec(dllimport) BOOL __stdcall VirtualProtect(void *lpAddress, SIZE_T dwSize, DWORD flNewProtect, DWORD *lpflOldProtect);
__declspec(dllimport) BOOL __stdcall VirtualFree(void *lpAddress, SIZE_T dwSize, DWORD dwFreeType);
__declspec(dllimport) BOOL __stdcall FlushInstructionCache(HANDLE hProcess, const void *lpBaseAddress, SIZE_T dwSize);
__declspec(dllimport) HANDLE __stdcall GetProcessHeap(void);
__declspec(dllimport) DWORD __stdcall GetProcessHeaps(DWORD NumberOfHeaps, HANDLE *ProcessHeaps);
__declspec(dllimport) void *__stdcall HeapAlloc(HANDLE hHeap, DWORD dwFlags, SIZE_T dwBytes);
__declspec(dllimport) BOOL __stdcall HeapFree(HANDLE hHeap, DWORD dwFlags, void *lpMem);
__declspec(dllimport) BOOL __stdcall QueryPerformanceCounter(int64_t *lpPerformanceCount);
__declspec(dllimport) BOOL __stdcall QueryPerformanceFrequency(int64_t *lpFrequency);
__declspec(dllimport) HANDLE __stdcall FindFirstFileA(LPCSTR lpFileName, WIN32_FIND_DATAA *lpFindFileData);
__declspec(dllimport) BOOL __stdcall FindNextFileA(HANDLE hFindFile, WIN32_FIND_DATAA *lpFindFileData);
__declspec(dllimport) BOOL __stdcall FindClose(HANDLE hFindFile);
__declspec(dllimport) void __stdcall GetSystemInfo(SYSTEM_INFO *lpSystemInfo);
__declspec(dllimport) void __stdcall GetNativeSystemInfo(SYSTEM_INFO *lpSystemInfo);
__declspec(dllimport) void __stdcall ExitProcess(DWORD uExitCode);

#define INVALID_HANDLE_VALUE ((HANDLE)(intptr_t)-1)
#define MEM_COMMIT        0x1000
#define MEM_RESERVE       0x2000
#define MEM_RELEASE       0x8000
#define PAGE_READWRITE    0x04
#define PAGE_EXECUTE_READ 0x20
#define HEAP_ZERO_MEMORY  0x00000008

/* =========================================================================
   Native MemoryArena & x32 Telemetry Struct (Visible in x32dbg Symbol Watch)
   ========================================================================= */
typedef struct {
    uint8_t *buffer;
    size_t capacity;
    size_t offset;
    size_t peak_used;
    uint32_t alloc_calls;
} NexArenaX32;

typedef struct {
    uint32_t teb_addr;
    uint32_t peb_addr;
    uint32_t image_base;
    uint32_t peb_nt_global_flag;
    uint8_t  peb_being_debugged;
    uint8_t  is_wow64;
    uint16_t native_arch;
    uint32_t ptr_size_bytes;
    uint32_t size_t_bytes;
    uint32_t heap_count;
    uint32_t heap_alloc_ptr;
    uint32_t wx_canary_addr;
    uint32_t wx_canary_ret;
    uint32_t arena_base;
    uint32_t arena_capacity_bytes;
    uint32_t arena_used_bytes;
    uint32_t arena_unused_bytes;
    uint32_t edge_tests_passed;
    uint32_t edge_tests_total;
    uint32_t dist_file_count;
    uint64_t dist_total_bytes;
    uint64_t rdtsc_peb_check;
    uint64_t rdtsc_heap_wx;
    uint64_t rdtsc_arena_edges;
} NexX32Report;

static volatile NexX32Report g_x32Report;
static int64_t g_qpcFreq = 1;
static char g_baseDir[512];
static char g_distDir[512];

/* =========================================================================
   Minimal String & Output Helpers (Zero CRT, Zero 64-bit Division Helpers)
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

static bool cstr_contains_ci(const char *hay, const char *needle) {
    if (!hay || !needle || !needle[0]) return false;
    for (size_t i = 0; hay[i]; i++) {
        size_t j = 0;
        while (needle[j]) {
            char a = hay[i + j];
            char b = needle[j];
            if (a >= 'A' && a <= 'Z') a = (char)(a + 32);
            if (b >= 'A' && b <= 'Z') b = (char)(b + 32);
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

static void out_u32(uint32_t v) {
    char buf[16];
    int idx = 0;
    if (v == 0) {
        buf[idx++] = '0';
    } else {
        char tmp[16];
        int t = 0;
        while (v > 0) {
            tmp[t++] = (char)('0' + (v % 10u));
            v /= 10u;
        }
        while (t > 0) buf[idx++] = tmp[--t];
    }
    buf[idx] = '\0';
    out_str(buf);
}

/* Double-dabble binary-to-BCD conversion avoids __aulldiv / __aullrem on x86 */
static void out_u64(uint64_t v) {
    uint8_t bcd[20];
    for (int i = 0; i < 20; i++) bcd[i] = 0;

    for (int bit = 63; bit >= 0; bit--) {
        for (int d = 0; d < 20; d++) {
            if (bcd[d] >= 5) bcd[d] = (uint8_t)(bcd[d] + 3);
        }
        uint8_t carry = (uint8_t)((v >> bit) & 1ULL);
        for (int d = 0; d < 20; d++) {
            uint8_t next_carry = (uint8_t)((bcd[d] >> 3) & 1u);
            bcd[d] = (uint8_t)(((bcd[d] << 1) | carry) & 0x0Fu);
            carry = next_carry;
        }
    }

    char out[24];
    int pos = 0;
    bool started = false;
    for (int d = 19; d >= 0; d--) {
        if (bcd[d] != 0 || started || d == 0) {
            started = true;
            out[pos++] = (char)('0' + bcd[d]);
        }
    }
    out[pos] = '\0';
    out_str(out);
}

static void out_hex32(uint32_t v) {
    static const char H[] = "0123456789ABCDEF";
    char buf[11];
    buf[0] = '0';
    buf[1] = 'x';
    for (int i = 0; i < 8; i++) {
        buf[2 + i] = H[(v >> ((7 - i) * 4)) & 0xF];
    }
    buf[10] = '\0';
    out_str(buf);
}

static void __attribute__((unused)) out_hex64(uint64_t v) {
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

static uint64_t NOINLINE nex_x32_rdtsc(void) {
    uint32_t lo = 0, hi = 0;
    __asm__ __volatile__("lfence; rdtsc" : "=a"(lo), "=d"(hi));
    return ((uint64_t)hi << 32) | lo;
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
   STAGE 1: WOW64 & FS:[0x18] TEB / FS:[0x30] PEB Inspection
   ========================================================================= */
NOINLINE void nex_x32_stage_peb_wow64_probe(bool *outDebuggerAttached) {
    uint64_t t0 = nex_x32_rdtsc();
    const uint8_t *teb = NULL;
    const uint8_t *peb = NULL;
    __asm__ __volatile__("movl %%fs:0x18, %0" : "=r"(teb));
    __asm__ __volatile__("movl %%fs:0x30, %0" : "=r"(peb));

    BOOL apiDbg = IsDebuggerPresent();
    BOOL remDbg = 0;
    CheckRemoteDebuggerPresent(GetCurrentProcess(), &remDbg);

    BOOL isWow64 = 0;
    IsWow64Process(GetCurrentProcess(), &isWow64);

    SYSTEM_INFO sysInfo;
    SYSTEM_INFO nativeInfo;
    for (size_t i = 0; i < sizeof(sysInfo); i++) ((uint8_t *)&sysInfo)[i] = 0;
    for (size_t i = 0; i < sizeof(nativeInfo); i++) ((uint8_t *)&nativeInfo)[i] = 0;
    GetSystemInfo(&sysInfo);
    GetNativeSystemInfo(&nativeInfo);

    /* 32-bit PEB offsets: +0x02 BeingDebugged, +0x08 ImageBaseAddress, +0x68 NtGlobalFlag */
    uint8_t  pebBeingDebugged = peb ? peb[0x02] : 0;
    uint32_t pebImageBase     = peb ? *(const uint32_t *)(peb + 0x08) : 0;
    uint32_t pebProcessHeap   = peb ? *(const uint32_t *)(peb + 0x18) : 0;
    uint32_t pebNtGlobalFlag  = peb ? *(const uint32_t *)(peb + 0x68) : 0;

    bool dbg = (apiDbg != 0) || (remDbg != 0) || (pebBeingDebugged != 0) || ((pebNtGlobalFlag & 0x70u) == 0x70u);
    if (outDebuggerAttached) *outDebuggerAttached = dbg;

    uint64_t t1 = nex_x32_rdtsc();

    g_x32Report.teb_addr           = (uint32_t)(uintptr_t)teb;
    g_x32Report.peb_addr           = (uint32_t)(uintptr_t)peb;
    g_x32Report.image_base         = pebImageBase;
    g_x32Report.peb_being_debugged = pebBeingDebugged;
    g_x32Report.peb_nt_global_flag = pebNtGlobalFlag;
    g_x32Report.is_wow64           = (uint8_t)(isWow64 != 0);
    g_x32Report.native_arch        = nativeInfo.wProcessorArchitecture;
    g_x32Report.rdtsc_peb_check    = t1 - t0;

    out_str("\n[STAGE 1] x86 WOW64, FS:[0x18] TEB & FS:[0x30] PEB Probe\n");
    out_str("  PID                  : "); out_u32(GetCurrentProcessId()); out_str("\n");
    out_str("  TEB Base (FS:[0x18]) : "); out_hex32(g_x32Report.teb_addr); out_str("\n");
    out_str("  PEB Base (FS:[0x30]) : "); out_hex32(g_x32Report.peb_addr); out_str("\n");
    out_str("  PEB.ImageBaseAddress : "); out_hex32(pebImageBase); out_str("\n");
    out_str("  PEB.ProcessHeap      : "); out_hex32(pebProcessHeap); out_str("\n");
    out_str("  PEB.BeingDebugged    : "); out_u32(pebBeingDebugged); out_str("\n");
    out_str("  PEB.NtGlobalFlag+0x68: "); out_hex32(pebNtGlobalFlag); out_str("\n");
    out_str("  IsWow64Process()     : "); out_u32((uint32_t)(isWow64 != 0));
    out_str(" (SysArch="); out_u32(sysInfo.wProcessorArchitecture);
    out_str(", NativeArch="); out_u32(nativeInfo.wProcessorArchitecture); out_str(")\n");
    out_str("  IsDebuggerPresent()  : "); out_u32((uint32_t)(apiDbg != 0));
    out_str(" (Remote="); out_u32((uint32_t)(remDbg != 0)); out_str(")\n");
    out_str("  RDTSC Delta (cycles) : "); out_u64(g_x32Report.rdtsc_peb_check); out_str("\n");
}

/* =========================================================================
   STAGE 2: Pointer-Width, size_t & 32-bit Address Space Checks
   ========================================================================= */
NOINLINE void nex_x32_stage_pointer_width_checks(void) {
    volatile uint32_t stackMarker = 0x32B17E55u;
    HMODULE hSelf = GetModuleHandleA(NULL);
    uintptr_t modAddr = (uintptr_t)hSelf;
    uintptr_t stackAddr = (uintptr_t)&stackMarker;
    uintptr_t globalAddr = (uintptr_t)&g_x32Report;

    size_t align64Mask = ~((size_t)64 - 1u);
    size_t maxSizeT = (size_t)-1;
    uint32_t truncationSample = (uint32_t)0x123456789ABCDEF0ULL;

    g_x32Report.ptr_size_bytes = (uint32_t)sizeof(void *);
    g_x32Report.size_t_bytes   = (uint32_t)sizeof(size_t);

    bool okWidth = (sizeof(void *) == 4) && (sizeof(size_t) == 4) && (maxSizeT == 0xFFFFFFFFu);
    bool okModMatch = ((uint32_t)modAddr == g_x32Report.image_base);

    out_str("\n[STAGE 2] 32-bit Pointer-Width, size_t & Alignment Mask Checks\n");
    out_str("  sizeof(void*)        : "); out_u32((uint32_t)sizeof(void *)); out_str(" bytes\n");
    out_str("  sizeof(size_t)       : "); out_u32((uint32_t)sizeof(size_t)); out_str(" bytes\n");
    out_str("  SIZE_MAX             : "); out_hex32((uint32_t)maxSizeT); out_str("\n");
    out_str("  ~(64 - 1) Mask       : "); out_hex32((uint32_t)align64Mask); out_str("\n");
    out_str("  GetModuleHandleA(0)  : "); out_hex32((uint32_t)modAddr);
    out_str(" (matches PEB="); out_u32(okModMatch ? 1u : 0u); out_str(")\n");
    out_str("  Stack Probe Addr     : "); out_hex32((uint32_t)stackAddr); out_str("\n");
    out_str("  Global Report Addr   : "); out_hex32((uint32_t)globalAddr); out_str("\n");
    out_str("  u64->u32 Truncation  : "); out_hex32(truncationSample);
    out_str(" (width_ok="); out_u32(okWidth ? 1u : 0u); out_str(")\n");
}

/* =========================================================================
   STAGE 3: 32-bit Win32 ProcessHeap & W^X VirtualAlloc Canary Probe
   ========================================================================= */
NOINLINE void nex_x32_stage_heap_and_wx_probe(void) {
    uint64_t t0 = nex_x32_rdtsc();

    HANDLE heaps[64];
    DWORD heapCount = GetProcessHeaps(64, heaps);
    HANDLE hDefaultHeap = GetProcessHeap();
    uint32_t *heapBuf = (uint32_t *)HeapAlloc(hDefaultHeap, HEAP_ZERO_MEMORY, 4096);
    bool heapOk = false;
    if (heapBuf) {
        heapBuf[0] = 0x4E455833u; /* 'NEX3' */
        heapBuf[1023] = 0x3358454Eu;
        heapOk = (heapBuf[0] == 0x4E455833u) && (heapBuf[1023] == 0x3358454Eu) && (((uintptr_t)heapBuf & 7u) == 0);
        g_x32Report.heap_alloc_ptr = (uint32_t)(uintptr_t)heapBuf;
        HeapFree(hDefaultHeap, 0, heapBuf);
    }

    void *wxPage = VirtualAlloc(NULL, 4096, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
    BOOL vpOk = 0;
    int wxRet = -1;
    if (wxPage) {
        uint8_t *code = (uint8_t *)wxPage;
        /* x86 machine code: mov eax, 42; ret */
        code[0] = 0xB8;
        code[1] = 0x2A;
        code[2] = 0x00;
        code[3] = 0x00;
        code[4] = 0x00;
        code[5] = 0xC3;

        DWORD oldProt = 0;
        vpOk = VirtualProtect(wxPage, 4096, PAGE_EXECUTE_READ, &oldProt);
        if (vpOk) {
            FlushInstructionCache(GetCurrentProcess(), wxPage, 4096);
            wxRet = ((int (*)(void))wxPage)();
        }
        g_x32Report.wx_canary_addr = (uint32_t)(uintptr_t)wxPage;
        g_x32Report.wx_canary_ret  = (uint32_t)wxRet;
        VirtualFree(wxPage, 0, MEM_RELEASE);
    }

    uint64_t t1 = nex_x32_rdtsc();
    g_x32Report.heap_count    = heapCount;
    g_x32Report.rdtsc_heap_wx = t1 - t0;

    out_str("\n[STAGE 3] 32-bit Heap & W^X VirtualAlloc Probe\n");
    out_str("  Active Win32 Heaps   : "); out_u32(heapCount); out_str("\n");
    out_str("  Default Heap Handle  : "); out_hex32((uint32_t)(uintptr_t)hDefaultHeap); out_str("\n");
    out_str("  HeapAlloc(4096) Ptr  : "); out_hex32(g_x32Report.heap_alloc_ptr);
    out_str(" (ok="); out_u32(heapOk ? 1u : 0u); out_str(")\n");
    out_str("  W^X VirtualAlloc     : "); out_hex32(g_x32Report.wx_canary_addr);
    out_str(" (PAGE_EXECUTE_READ="); out_u32(vpOk ? 1u : 0u);
    out_str(", ret="); out_u32((uint32_t)wxRet); out_str(")\n");
    out_str("  RDTSC Delta (cycles) : "); out_u64(g_x32Report.rdtsc_heap_wx); out_str("\n");
}

/* =========================================================================
   STAGE 4: Hardened 32-bit MemoryArena Alignment & Overflow Edge Checks
   ========================================================================= */
static void *arena_alloc_safe_x32(NexArenaX32 *arena, size_t size, size_t align) {
    if (!arena || !arena->buffer || size == 0) return NULL;
    if (align == 0 || (align & (align - 1u)) != 0) return NULL;
    if (arena->offset > arena->capacity) return NULL;

    uintptr_t base = (uintptr_t)arena->buffer;
    uintptr_t cur = base + arena->offset;
    if (cur < base) return NULL;

    uintptr_t mask = (uintptr_t)(align - 1u);
    if (cur > ((uintptr_t)-1) - mask) return NULL;

    uintptr_t aligned = (cur + mask) & ~mask;
    size_t aligned_offset = (size_t)(aligned - base);
    if (aligned_offset >= arena->capacity) return NULL;
    if (size > arena->capacity - aligned_offset) return NULL;

    size_t nextOff = aligned_offset + size;
    arena->offset = nextOff;
    if (nextOff > arena->peak_used) arena->peak_used = nextOff;
    arena->alloc_calls++;
    return (void *)aligned;
}

NOINLINE void nex_x32_stage_arena_edge_checks(void) {
    uint64_t t0 = nex_x32_rdtsc();
    const size_t ARENA_CAP = 256u * 1024u;

    NexArenaX32 arena;
    arena.buffer = (uint8_t *)VirtualAlloc(NULL, ARENA_CAP, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
    arena.capacity = arena.buffer ? ARENA_CAP : 0;
    arena.offset = 0;
    arena.peak_used = 0;
    arena.alloc_calls = 0;

    uint32_t passed = 0;
    const uint32_t total = 6;
    bool alignedOk = true;

    if (arena.buffer) {
        /* Allocate 42 active 1024-byte blocks aligned to 64 bytes */
        for (int i = 0; i < 42; i++) {
            uint8_t *slot = (uint8_t *)arena_alloc_safe_x32(&arena, 1024u, 64u);
            if (!slot || (((uintptr_t)slot & 63u) != 0)) {
                alignedOk = false;
            } else {
                slot[0] = (uint8_t)(i & 0xFF);
            }
        }
        if (alignedOk && arena.alloc_calls == 42u) passed++;

        size_t savedOffset = arena.offset;

        /* Edge 1: align == 0 (would underflow align - 1 to 0xFFFFFFFF in naive code) */
        if (arena_alloc_safe_x32(&arena, 64u, 0u) == NULL && arena.offset == savedOffset) passed++;

        /* Edge 2: non-power-of-two alignment (align = 12) */
        if (arena_alloc_safe_x32(&arena, 64u, 12u) == NULL && arena.offset == savedOffset) passed++;

        /* Edge 3: 32-bit size_t overflow edge (SIZE_MAX / near-4GB wraparound) */
        if (arena_alloc_safe_x32(&arena, (size_t)-1, 16u) == NULL && arena.offset == savedOffset) passed++;

        /* Edge 4: offset + size 32-bit wraparound edge (0xFFFFFC00u) */
        if (arena_alloc_safe_x32(&arena, 0xFFFFFC00u, 64u) == NULL && arena.offset == savedOffset) passed++;

        /* Edge 5: oversized alignment & capacity exhaustion */
        if (arena_alloc_safe_x32(&arena, 64u, 0x80000000u) == NULL &&
            arena_alloc_safe_x32(&arena, ARENA_CAP, 64u) == NULL &&
            arena.offset == savedOffset) {
            passed++;
        }

        g_x32Report.arena_base           = (uint32_t)(uintptr_t)arena.buffer;
        g_x32Report.arena_capacity_bytes = (uint32_t)arena.capacity;
        g_x32Report.arena_used_bytes     = (uint32_t)arena.offset;
        g_x32Report.arena_unused_bytes   = (uint32_t)(arena.capacity - arena.offset);

        VirtualFree(arena.buffer, 0, MEM_RELEASE);
    }

    uint64_t t1 = nex_x32_rdtsc();
    g_x32Report.edge_tests_passed = passed;
    g_x32Report.edge_tests_total  = total;
    g_x32Report.rdtsc_arena_edges = t1 - t0;

    out_str("\n[STAGE 4] 32-bit MemoryArena Alignment & Overflow Edge Checks\n");
    out_str("  MemoryArena Base     : "); out_hex32(g_x32Report.arena_base); out_str("\n");
    out_str("  MemoryArena Capacity : "); out_u32(g_x32Report.arena_capacity_bytes); out_str(" bytes\n");
    out_str("  MemoryArena Used     : "); out_u32(g_x32Report.arena_used_bytes); out_str(" bytes\n");
    out_str("  MemoryArena Unused   : "); out_u32(g_x32Report.arena_unused_bytes); out_str(" bytes\n");
    out_str("  Edge Guard Checks    : "); out_u32(passed); out_str("/"); out_u32(total); out_str(" passed\n");
}

/* =========================================================================
   STAGE 5: Scan Compiled dist/ Web Bundle Footprint
   ========================================================================= */
static uint64_t scan_dir_files(const char *dirPath, uint32_t *outCount, uint32_t depth) {
    if (!dirPath || depth > 16u) return 0;

    size_t dirLen = cstr_len(dirPath);
    if (dirLen + 3u >= 512u) return 0;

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
        size_t nameLen = cstr_len(fd.cFileName);
        if (dirLen + 1u + nameLen + 1u > 512u) continue;

        char full[512];
        cstr_copy(full, dirPath, sizeof(full));
        cstr_cat(full, "\\", sizeof(full));
        cstr_cat(full, fd.cFileName, sizeof(full));

        if (fd.dwFileAttributes & 0x10u /* FILE_ATTRIBUTE_DIRECTORY */) {
            total += scan_dir_files(full, outCount, depth + 1u);
        } else {
            uint64_t sz = ((uint64_t)fd.nFileSizeHigh << 32) | (uint64_t)fd.nFileSizeLow;
            total += sz;
            if (outCount) (*outCount)++;
        }
    } while (FindNextFileA(hFind, &fd));

    FindClose(hFind);
    return total;
}

NOINLINE void nex_x32_stage_scan_dist_footprint(void) {
    uint32_t fileCount = 0;
    uint64_t totalBytes = scan_dir_files(g_distDir, &fileCount, 0);
    g_x32Report.dist_file_count  = fileCount;
    g_x32Report.dist_total_bytes = totalBytes;

    out_str("\n[STAGE 5] Compiled Web Distribution (dist/) Footprint\n");
    out_str("  dist/ Path           : "); out_str(g_distDir); out_str("\n");
    out_str("  Files Count          : "); out_u32(fileCount); out_str("\n");
    out_str("  Total Payload Size   : "); out_u64(totalBytes); out_str(" bytes (");
    out_u64(totalBytes >> 20); out_str(" MB)\n");
}

int main(void) {
    QueryPerformanceFrequency(&g_qpcFreq);
    resolve_paths();

    const char *cmd = GetCommandLineA();
    bool wantAudit = cstr_contains_ci(cmd, "--audit");
    bool wantPause = cstr_contains_ci(cmd, "--pause");
    bool noPause   = cstr_contains_ci(cmd, "--nopause");
    bool dbgAttached = false;

    out_str("==================================================================\n");
    out_str("  NEXCHAT NATIVE x86 (32-BIT) DIAGNOSTIC HARNESS (CODEVIEW PDB)\n");
    out_str("==================================================================\n");

    nex_x32_stage_peb_wow64_probe(&dbgAttached);
    nex_x32_stage_pointer_width_checks();
    nex_x32_stage_heap_and_wx_probe();
    nex_x32_stage_arena_edge_checks();
    nex_x32_stage_scan_dist_footprint();

    out_str("\n==================================================================\n");
    out_str("  X32DBG DIAGNOSTIC RUN COMPLETE (dbg="); out_u32(dbgAttached ? 1u : 0u);
    out_str(") - EXIT 0\n");
    out_str("==================================================================\n");

    if (!noPause && (wantPause || (dbgAttached && !wantAudit))) {
        out_str("\n[x32dbg Pause] Press Enter to exit...\n");
        HANDLE hIn = GetStdHandle((DWORD)-10);
        char buf[8];
        DWORD read = 0;
        if (hIn && hIn != INVALID_HANDLE_VALUE) ReadFile(hIn, buf, sizeof(buf), &read, NULL);
    }

    ExitProcess(0);
    return 0;
}
