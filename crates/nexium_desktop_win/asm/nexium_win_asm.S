/*
 * NEXIUM Windows x86_64 Assembly Routines (MS x64 ABI: RCX, RDX, R8, R9 / XMM0..XMM3)
 * Assembled directly with LLVM Clang (`--target=x86_64-pc-windows-msvc`).
 */

.text
.align 16

/* uint64_t nex_x64_rdtsc(void)
 * Synchronized CPU Time Stamp Counter read via LFENCE + RDTSC.
 */
.globl nex_x64_rdtsc
nex_x64_rdtsc:
    lfence
    rdtsc
    shlq $32, %rdx
    orq %rdx, %rax
    ret

/* uint32_t nex_x64_cpuid_flags(void)
 * Returns packed hardware feature bits:
 *   bit 0: SSE2, bit 1: AES-NI, bit 2: AVX, bit 3: AVX2
 */
.globl nex_x64_cpuid_flags
nex_x64_cpuid_flags:
    pushq %rbx
    xorl %r8d, %r8d

    movl $1, %eax
    xorl %ecx, %ecx
    cpuid
    testl $(1 << 26), %edx       /* SSE2 */
    jz .Lchk_aes
    orl $1, %r8d
.Lchk_aes:
    testl $(1 << 25), %ecx       /* AES-NI */
    jz .Lchk_avx
    orl $2, %r8d
.Lchk_avx:
    testl $(1 << 28), %ecx       /* AVX */
    jz .Lchk_ext
    orl $4, %r8d

.Lchk_ext:
    xorl %eax, %eax
    cpuid
    cmpl $7, %eax
    jl .Lflags_done
    movl $7, %eax
    xorl %ecx, %ecx
    cpuid
    testl $(1 << 5), %ebx        /* AVX2 */
    jz .Lflags_done
    orl $8, %r8d

.Lflags_done:
    movl %r8d, %eax
    popq %rbx
    ret

/* float nex_x64_sse2_peak_abs_f32(const float *ptr, int count)
 * MS x64 ABI: RCX = ptr, EDX = count, XMM0 = return float
 * Computes 4-lane SSE2 absolute max with zero heap allocations.
 */
.globl nex_x64_sse2_peak_abs_f32
nex_x64_sse2_peak_abs_f32:
    xorps %xmm0, %xmm0
    testl %edx, %edx
    jle .Lsse_done
    testq %rcx, %rcx
    jz .Lsse_done

    /* XMM3 = 0x7FFFFFFF sign-clear mask across 4 lanes */
    movl $0x7FFFFFFF, %eax
    movd %eax, %xmm3
    pshufd $0, %xmm3, %xmm3

.Lsse_loop4:
    cmpl $4, %edx
    jl .Lsse_tail_prep
    prefetcht0 64(%rcx)
    movups (%rcx), %xmm1
    andps %xmm3, %xmm1
    maxps %xmm1, %xmm0
    addq $16, %rcx
    subl $4, %edx
    jmp .Lsse_loop4

.Lsse_tail_prep:
    /* Horizontal max reduction of 4 lanes in XMM0 */
    movaps %xmm0, %xmm1
    shufps $0x4E, %xmm1, %xmm1   /* (2,3,0,1) */
    maxps %xmm1, %xmm0
    movaps %xmm0, %xmm1
    shufps $0x11, %xmm1, %xmm1   /* (1,0,1,0) */
    maxss %xmm1, %xmm0

    testl %edx, %edx
    jle .Lsse_done
.Lsse_loop1:
    movss (%rcx), %xmm1
    andps %xmm3, %xmm1
    maxss %xmm1, %xmm0
    addq $4, %rcx
    decl %edx
    jg .Lsse_loop1

.Lsse_done:
    ret

/* uint32_t nex_x64_classify_thermal_mask(int32_t ac_online, int32_t battery_pct, int32_t temp_deci_c)
 * MS x64 ABI: ECX = ac_online, EDX = battery_pct, R8D = temp_deci_c -> EAX bitmask:
 *   bit 0 (1): AC charging active
 *   bit 1 (2): thermal warm/hot (temp_deci_c >= 380)
 *   bit 2 (4): low unplugged battery (<= 20)
 *   bit 3 (8): maintenance safe (ac_online != 0 && (pct == 255 || pct >= 25) && (temp < 0 || temp < 395))
 */
.globl nex_x64_classify_thermal_mask
nex_x64_classify_thermal_mask:
    xorl %eax, %eax
    testl %ecx, %ecx
    jz .Lwin_not_ac
    orl $1, %eax
.Lwin_not_ac:
    cmpl $380, %r8d
    jl .Lwin_not_warm
    orl $2, %eax
.Lwin_not_warm:
    testl %ecx, %ecx
    jnz .Lwin_chk_maint
    cmpl $20, %edx
    jg .Lwin_chk_maint
    orl $4, %eax
.Lwin_chk_maint:
    testl %ecx, %ecx
    jz .Lwin_pwr_done
    cmpl $255, %edx
    je .Lwin_chk_temp_maint
    cmpl $25, %edx
    jl .Lwin_pwr_done
.Lwin_chk_temp_maint:
    testl %r8d, %r8d
    js .Lwin_maint_ok
    cmpl $395, %r8d
    jge .Lwin_pwr_done
.Lwin_maint_ok:
    orl $8, %eax
.Lwin_pwr_done:
    ret
