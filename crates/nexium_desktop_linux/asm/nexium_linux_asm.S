/* NEXIUM Linux Multi-Arch Assembly Core (SysV x86_64 + AArch64 NEON)
 * Exports:
 *   uint64_t nex_linux_rdtsc(void);
 *   uint32_t nex_linux_cpuid_flags(void);   // bit0=SSE2, bit1=AES, bit2=AVX, bit3=AVX2, bit4=NEON
 *   float    nex_linux_simd_peak_abs_f32(const float *ptr, int count);
 */

    .text

#if defined(__x86_64__) || defined(_M_X64)

    .globl nex_linux_rdtsc
    .type nex_linux_rdtsc, @function
nex_linux_rdtsc:
    rdtsc
    shlq $32, %rdx
    orq %rdx, %rax
    ret
    .size nex_linux_rdtsc, .-nex_linux_rdtsc

    .globl nex_linux_cpuid_flags
    .type nex_linux_cpuid_flags, @function
nex_linux_cpuid_flags:
    pushq %rbx
    xorl %r8d, %r8d

    xorl %eax, %eax
    cpuid
    movl %eax, %r9d

    movl $1, %eax
    xorl %ecx, %ecx
    cpuid
    testl $(1 << 26), %edx       /* SSE2 */
    jz .Llin_no_sse2
    orl $1, %r8d
.Llin_no_sse2:
    testl $(1 << 25), %ecx       /* AES-NI */
    jz .Llin_no_aes
    orl $2, %r8d
.Llin_no_aes:
    testl $(1 << 28), %ecx       /* AVX */
    jz .Llin_no_avx
    orl $4, %r8d
.Llin_no_avx:

    cmpl $7, %r9d
    jl .Llin_cpuid_done
    movl $7, %eax
    xorl %ecx, %ecx
    cpuid
    testl $(1 << 5), %ebx        /* AVX2 */
    jz .Llin_cpuid_done
    orl $8, %r8d
.Llin_cpuid_done:
    movl %r8d, %eax
    popq %rbx
    ret
    .size nex_linux_cpuid_flags, .-nex_linux_cpuid_flags

    .globl nex_linux_simd_peak_abs_f32
    .type nex_linux_simd_peak_abs_f32, @function
nex_linux_simd_peak_abs_f32:
    xorps %xmm0, %xmm0
    testq %rdi, %rdi
    jz .Llin_peak_done
    testl %esi, %esi
    jle .Llin_peak_done

    movl $0x7fffffff, %eax
    movd %eax, %xmm3
    pshufd $0, %xmm3, %xmm3

    cmpl $4, %esi
    jl .Llin_peak_tail
.Llin_peak_vec4:
    prefetcht0 64(%rdi)
    movups (%rdi), %xmm1
    andps %xmm3, %xmm1
    maxps %xmm1, %xmm0
    addq $16, %rdi
    subl $4, %esi
    cmpl $4, %esi
    jge .Llin_peak_vec4

    movaps %xmm0, %xmm1
    shufps $0x4e, %xmm1, %xmm1
    maxps %xmm1, %xmm0
    movaps %xmm0, %xmm1
    shufps $0xb1, %xmm1, %xmm1
    maxps %xmm1, %xmm0

.Llin_peak_tail:
    testl %esi, %esi
    jle .Llin_peak_done
.Llin_peak_s1:
    movss (%rdi), %xmm1
    andps %xmm3, %xmm1
    maxss %xmm1, %xmm0
    addq $4, %rdi
    decl %esi
    jnz .Llin_peak_s1

.Llin_peak_done:
    ret
    .size nex_linux_simd_peak_abs_f32, .-nex_linux_simd_peak_abs_f32

#elif defined(__aarch64__)

    .globl nex_linux_rdtsc
    .type nex_linux_rdtsc, %function
nex_linux_rdtsc:
    isb
    mrs x0, cntvct_el0
    ret
    .size nex_linux_rdtsc, .-nex_linux_rdtsc

    .globl nex_linux_cpuid_flags
    .type nex_linux_cpuid_flags, %function
nex_linux_cpuid_flags:
    mov w0, #16                  /* NEON baseline on AArch64 */
    ret
    .size nex_linux_cpuid_flags, .-nex_linux_cpuid_flags

    .globl nex_linux_simd_peak_abs_f32
    .type nex_linux_simd_peak_abs_f32, %function
nex_linux_simd_peak_abs_f32:
    movi v0.4s, #0
    cbz x0, 3f
    cmp w1, #0
    ble 3f

    cmp w1, #4
    blt 2f
1:
    prfm pldl1keep, [x0, #64]
    ldr q1, [x0], #16
    fabs v1.4s, v1.4s
    fmaxnm v0.4s, v0.4s, v1.4s
    sub w1, w1, #4
    cmp w1, #4
    bge 1b

    fmaxnmv s0, v0.4s

2:
    cmp w1, #0
    ble 3f
4:
    ldr s1, [x0], #4
    fabs s1, s1
    fmaxnm s0, s0, s1
    subs w1, w1, #1
    bgt 4b

3:
    ret
    .size nex_linux_simd_peak_abs_f32, .-nex_linux_simd_peak_abs_f32

#else
/* Portable C-ABI fallback exported from nexium_linux_sys.c if other arch */
#endif

#if defined(__ELF__)
    .section .note.GNU-stack,"",@progbits
#endif
