#include "nexium_ios_core.h"

#include <mach/mach.h>
#include <os/proc.h>
#include <pthread/qos.h>
#include <sys/sysctl.h>
#include <unistd.h>

#if defined(__aarch64__) || defined(__arm64__)
extern uint64_t nex_ios_arm64_cntvct(void);
extern float nex_ios_arm64_peak_abs_f32(const float *ptr, int32_t count);
#elif defined(__x86_64__)
extern uint64_t nex_ios_x64_rdtsc(void);
extern float nex_ios_x64_sse2_peak_abs_f32(const float *ptr, int32_t count);
#endif

const char *nex_ios_c_core_version(void) {
#if defined(__aarch64__) || defined(__arm64__)
    return "NEXIUM-IOS-ARM64-NEON-1.0.0";
#else
    return "NEXIUM-IOS-X64-SSE2-1.0.0";
#endif
}

int32_t nex_ios_is_neon_enabled(void) {
#if defined(__aarch64__) || defined(__arm64__)
    return 1;
#else
    return 0;
#endif
}

uint64_t nex_ios_read_cycle_counter(void) {
#if defined(__aarch64__) || defined(__arm64__)
    return nex_ios_arm64_cntvct();
#elif defined(__x86_64__)
    return nex_ios_x64_rdtsc();
#else
    return 0;
#endif
}

int32_t nex_ios_boost_qos(int32_t active) {
    qos_class_t qos = active ? QOS_CLASS_USER_INTERACTIVE : QOS_CLASS_UTILITY;
    if (pthread_set_qos_class_self_np(qos, 0) == 0) {
        return (int32_t)qos;
    }
    return 0;
}

void nex_ios_query_hardware(
    uint32_t *out_cores,
    uint32_t *out_page_size,
    uint64_t *out_total_ram_mb,
    uint64_t *out_avail_ram_mb,
    uint64_t *out_app_footprint_kb,
    uint32_t *out_mem_load_pct
) {
    int ncpu = 1;
    size_t len = sizeof(ncpu);
    if (sysctlbyname("hw.ncpu", &ncpu, &len, NULL, 0) != 0 || ncpu < 1) {
        long sc = sysconf(_SC_NPROCESSORS_ONLN);
        ncpu = (sc > 0) ? (int)sc : 1;
    }
    if (out_cores) *out_cores = (uint32_t)ncpu;

    long psize = sysconf(_SC_PAGESIZE);
    if (out_page_size) *out_page_size = (psize > 0) ? (uint32_t)psize : 16384U;

    uint64_t memsize = 0;
    size_t mlen = sizeof(memsize);
    if (sysctlbyname("hw.memsize", &memsize, &mlen, NULL, 0) != 0) {
        memsize = 0;
    }
    uint64_t total_mb = memsize / (1024ULL * 1024ULL);
    if (out_total_ram_mb) *out_total_ram_mb = total_mb;

    uint64_t avail_mb = (uint64_t)(os_proc_available_memory() / (1024ULL * 1024ULL));
    if (avail_mb == 0 && total_mb > 0) {
        avail_mb = total_mb / 2;
    }
    if (out_avail_ram_mb) *out_avail_ram_mb = avail_mb;

    uint64_t footprint_kb = 0;
    task_vm_info_data_t vm_info;
    mach_msg_type_number_t count = TASK_VM_INFO_COUNT;
    if (task_info(mach_task_self(), TASK_VM_INFO, (task_info_t)&vm_info, &count) == KERN_SUCCESS) {
        footprint_kb = (uint64_t)(vm_info.phys_footprint / 1024ULL);
    }
    if (out_app_footprint_kb) *out_app_footprint_kb = footprint_kb;

    uint32_t load_pct = 0;
    if (total_mb > 0 && avail_mb <= total_mb) {
        load_pct = (uint32_t)(((total_mb - avail_mb) * 100ULL) / total_mb);
    }
    if (out_mem_load_pct) *out_mem_load_pct = load_pct;
}

static float nex_ios_scalar_peak_abs_f32(const float *ptr, int32_t count) {
    float peak = 0.0f;
    for (int32_t i = 0; i < count; i++) {
        float v = ptr[i];
        if (v < 0.0f) v = -v;
        if (v > peak) peak = v;
    }
    return peak;
}

void nex_ios_compute_waveform_peaks(
    const float *samples,
    int32_t sample_count,
    int32_t bar_count,
    int32_t *out_bars
) {
    if (!out_bars || bar_count <= 0) return;
    int32_t bc = bar_count > 256 ? 256 : bar_count;
    if (!samples || sample_count <= 0) {
        for (int32_t i = 0; i < bc; i++) out_bars[i] = 16;
        return;
    }

    for (int32_t b = 0; b < bc; b++) {
        int32_t s0 = (int32_t)(((int64_t)b * sample_count) / bc);
        int32_t s1 = (int32_t)(((int64_t)(b + 1) * sample_count) / bc);
        if (s1 <= s0) s1 = s0 + 1;
        if (s1 > sample_count) s1 = sample_count;
        int32_t span = s1 - s0;

        float peak = 0.0f;
#if defined(__aarch64__) || defined(__arm64__)
        peak = nex_ios_arm64_peak_abs_f32(samples + s0, span);
#elif defined(__x86_64__)
        peak = nex_ios_x64_sse2_peak_abs_f32(samples + s0, span);
#else
        peak = nex_ios_scalar_peak_abs_f32(samples + s0, span);
#endif
        if (peak < 0.0f) peak = 0.0f;
        if (peak > 1.0f) peak = 1.0f;
        out_bars[b] = (int32_t)(peak * 88.0f + 12.0f);
    }
}

int32_t nex_ios_evaluate_power_policy_flags(int32_t charging, int32_t battery_pct, int32_t thermal_state) {
    /* bit 0: charging, bit 1: coolChargeMode, bit 2: allowMaintenance */
    int32_t flags = charging ? 1 : 0;
    int32_t warm_or_hot = (thermal_state >= 2) ? 1 : 0;
    int32_t low_batt = (battery_pct >= 0 && battery_pct <= 20) ? 1 : 0;
    if ((charging && warm_or_hot) || (!charging && low_batt)) {
        flags |= 2;
    }
    if (charging && (battery_pct < 0 || battery_pct >= 25) && thermal_state <= 1) {
        flags |= 4;
    }
    return flags;
}
