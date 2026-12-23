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
