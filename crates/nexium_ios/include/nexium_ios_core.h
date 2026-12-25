#ifndef NEXIUM_IOS_CORE_H
#define NEXIUM_IOS_CORE_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

const char *nex_ios_c_core_version(void);
int32_t nex_ios_is_neon_enabled(void);
uint64_t nex_ios_read_cycle_counter(void);
int32_t nex_ios_boost_qos(int32_t active);

void nex_ios_query_hardware(
    uint32_t *out_cores,
    uint32_t *out_page_size,
    uint64_t *out_total_ram_mb,
    uint64_t *out_avail_ram_mb,
    uint64_t *out_app_footprint_kb,
    uint32_t *out_mem_load_pct
);

void nex_ios_compute_waveform_peaks(
    const float *samples,
    int32_t sample_count,
    int32_t bar_count,
    int32_t *out_bars
);
int32_t nex_ios_evaluate_power_policy_flags(int32_t charging, int32_t battery_pct, int32_t thermal_state);

#ifdef __cplusplus
}
#endif

#endif
