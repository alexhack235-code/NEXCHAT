/* NEXIUM iOS Mach-O ARM64 NEON + x86_64 Simulator Assembly Core
 * Mach-O C symbols require leading underscores.
 */

    .text

#if defined(__aarch64__) || defined(__arm64__)

    .globl _nex_ios_arm64_cntvct
    .p2align 2
_nex_ios_arm64_cntvct:
    isb
    mrs x0, cntvct_el0
    ret

    .globl _nex_ios_arm64_peak_abs_f32
    .p2align 2
_nex_ios_arm64_peak_abs_f32:
    movi v0.4s, #0
    cbz x0, Lios_peak_done
    cmp w1, #0
    ble Lios_peak_done

    cmp w1, #4
    blt Lios_peak_tail
Lios_peak_vec4:
    prfm pldl1keep, [x0, #64]
    ldr q1, [x0], #16
    fabs v1.4s, v1.4s
    fmaxnm v0.4s, v0.4s, v1.4s
    sub w1, w1, #4
    cmp w1, #4
    bge Lios_peak_vec4

    fmaxnmv s0, v0.4s

Lios_peak_tail:
    cmp w1, #0
    ble Lios_peak_done
Lios_peak_s1:
    ldr s1, [x0], #4
    fabs s1, s1
    fmaxnm s0, s0, s1
    subs w1, w1, #1
    bgt Lios_peak_s1

Lios_peak_done:
    ret

    .globl _nex_ios_arm64_xor_bytes
    .p2align 2
_nex_ios_arm64_xor_bytes:
    cbz x0, Lios_xor_done
    cbz x1, Lios_xor_done
    cmp w2, #0
    ble Lios_xor_done

    cmp w2, #16
    blt Lios_xor_tail
Lios_xor_vec16:
    prfm pldl1keep, [x0, #64]
    ldr q0, [x0], #16
    ldr q1, [x1]
    eor v0.16b, v0.16b, v1.16b
    str q0, [x1], #16
    sub w2, w2, #16
    cmp w2, #16
    bge Lios_xor_vec16

Lios_xor_tail:
    cmp w2, #0
    ble Lios_xor_done
Lios_xor_b1:
    ldrb w3, [x0], #1
    ldrb w4, [x1]
    eor w3, w3, w4
    strb w3, [x1], #1
    subs w2, w2, #1
    bgt Lios_xor_b1

Lios_xor_done:
    ret

#elif defined(__x86_64__)

    .globl _nex_ios_x64_rdtsc
    .p2align 4
_nex_ios_x64_rdtsc:
    rdtsc
    shlq $32, %rdx
    orq %rdx, %rax
    ret

    .globl _nex_ios_x64_sse2_peak_abs_f32
    .p2align 4
_nex_ios_x64_sse2_peak_abs_f32:
    xorps %xmm0, %xmm0
    testq %rdi, %rdi
    jz Lios_x64_done
    testl %esi, %esi
    jle Lios_x64_done

    movl $0x7fffffff, %eax
    movd %eax, %xmm3
    pshufd $0, %xmm3, %xmm3

    cmpl $4, %esi
    jl Lios_x64_tail
Lios_x64_vec4:
    prefetcht0 64(%rdi)
    movups (%rdi), %xmm1
    andps %xmm3, %xmm1
    maxps %xmm1, %xmm0
    addq $16, %rdi
    subl $4, %esi
    cmpl $4, %esi
    jge Lios_x64_vec4

    movaps %xmm0, %xmm1
    shufps $0x4e, %xmm1, %xmm1
    maxps %xmm1, %xmm0
    movaps %xmm0, %xmm1
    shufps $0xb1, %xmm1, %xmm1
    maxps %xmm1, %xmm0

Lios_x64_tail:
    testl %esi, %esi
    jle Lios_x64_done
Lios_x64_s1:
    movss (%rdi), %xmm1
    andps %xmm3, %xmm1
    maxss %xmm1, %xmm0
    addq $4, %rdi
    decl %esi
    jnz Lios_x64_s1

Lios_x64_done:
    ret

#endif
