/*
 * NEXIUM ARM64 (AArch64) Hardware Assembly & NEON SIMD Routines
 * Compiled natively via Android NDK Clang into libnexium_c_core.so
 */

#if defined(__aarch64__)

.text
.align 4

/* uint64_t nex_arm64_read_cntvct(void) — Direct EL0 virtual cycle counter read */
.global nex_arm64_read_cntvct
.type nex_arm64_read_cntvct, %function
nex_arm64_read_cntvct:
    isb
    mrs x0, cntvct_el0
    ret
.size nex_arm64_read_cntvct, .-nex_arm64_read_cntvct

/* uint64_t nex_arm64_read_cntfrq(void) — Direct counter frequency in Hz */
.global nex_arm64_read_cntfrq
.type nex_arm64_read_cntfrq, %function
nex_arm64_read_cntfrq:
    mrs x0, cntfrq_el0
    ret
.size nex_arm64_read_cntfrq, .-nex_arm64_read_cntfrq

/* float nex_arm64_neon_peak_abs_f32(const float *ptr, int count)
 * Vectorized 4-lane NEON float peak-abs finder with L1 cache prefetching.
 * Args: x0 = ptr, w1 = count. Returns s0 = max(|ptr[i]|).
 */
.global nex_arm64_neon_peak_abs_f32
.type nex_arm64_neon_peak_abs_f32, %function
nex_arm64_neon_peak_abs_f32:
    fmov s0, wzr
    cmp w1, #0
    b.le .Lpeak_done
    dup v0.4s, v0.s[0]

    /* Fast path: 4 floats per iteration */
.Lpeak_loop4:
    cmp w1, #4
    b.lt .Lpeak_tail
    prfm pldl1keep, [x0, #64]
    ld1 {v1.4s}, [x0], #16
    fabs v1.4s, v1.4s
    fmax v0.4s, v0.4s, v1.4s
    sub w1, w1, #4
    b .Lpeak_loop4

.Lpeak_tail:
    fmaxv s0, v0.4s
    cmp w1, #0
    b.le .Lpeak_done

.Lpeak_loop1:
    ldr s1, [x0], #4
    fabs s1, s1
    fmax s0, s0, s1
    subs w1, w1, #1
    b.gt .Lpeak_loop1

.Lpeak_done:
    ret
.size nex_arm64_neon_peak_abs_f32, .-nex_arm64_neon_peak_abs_f32

/* void nex_arm64_neon_xor_bytes(uint8_t *dst, const uint8_t *src, uint8_t mask, int len)
 * 16-byte/iter NEON SIMD fast XOR buffer transform.
 * Args: x0 = dst, x1 = src, w2 = mask, w3 = len
 */
.global nex_arm64_neon_xor_bytes
.type nex_arm64_neon_xor_bytes, %function
nex_arm64_neon_xor_bytes:
    cmp w3, #0
    b.le .Lxor_done
    dup v0.16b, w2

.Lxor_loop16:
    cmp w3, #16
    b.lt .Lxor_tail
    prfm pldl1keep, [x1, #64]
    ld1 {v1.16b}, [x1], #16
    eor v1.16b, v1.16b, v0.16b
    st1 {v1.16b}, [x0], #16
    sub w3, w3, #16
    b .Lxor_loop16

.Lxor_tail:
    cmp w3, #0
    b.le .Lxor_done
.Lxor_loop1:
    ldrb w4, [x1], #1
    eor w4, w4, w2
    strb w4, [x0], #1
    subs w3, w3, #1
    b.gt .Lxor_loop1

.Lxor_done:
    ret
.size nex_arm64_neon_xor_bytes, .-nex_arm64_neon_xor_bytes

/* uint32_t nex_arm64_classify_power_policy(int32_t ac_online, int32_t battery_pct, int32_t temp_deci_c)
 * Args: w0 = ac_online (0/1), w1 = battery_pct (0..100 or 255), w2 = temp_deci_c (tenths of deg C, <0 unknown)
 * Returns packed w0 bitmask:
 *   bit 0 (1): AC/USB charging active
 *   bit 1 (2): thermal warm/hot (>= 380 deci-C)
 *   bit 2 (4): low unplugged battery (<= 20%)
 *   bit 3 (8): maintenance safe (charging && (pct == 255 || pct >= 25) && (temp < 0 || temp < 395))
 */
.global nex_arm64_classify_power_policy
.type nex_arm64_classify_power_policy, %function
nex_arm64_classify_power_policy:
    mov w3, #0
    cbz w0, .Larm_chk_warm
    orr w3, w3, #1

.Larm_chk_warm:
    cmp w2, #380
    b.lt .Larm_chk_low
    orr w3, w3, #2

.Larm_chk_low:
    cbnz w0, .Larm_chk_maint
    cmp w1, #20
    b.gt .Larm_chk_maint
    orr w3, w3, #4

.Larm_chk_maint:
    cbz w0, .Larm_pwr_done
    cmp w1, #255
    b.eq .Larm_chk_temp
    cmp w1, #25
    b.lt .Larm_pwr_done
.Larm_chk_temp:
    cmp w2, #0
    b.lt .Larm_maint_ok
    cmp w2, #395
    b.ge .Larm_pwr_done
.Larm_maint_ok:
    orr w3, w3, #8

.Larm_pwr_done:
    mov w0, w3
    ret
.size nex_arm64_classify_power_policy, .-nex_arm64_classify_power_policy

#endif
