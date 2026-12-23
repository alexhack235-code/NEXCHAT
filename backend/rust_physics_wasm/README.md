# NEXIUM Rust WebAssembly Physics & Speed Core

Zero-dependency `#![no_std]` Rust crate targeting `wasm32-unknown-unknown` (`public/wasm/nexium_physics.wasm`) for NEXCHAT's Android WebView and Web builds.

## What It Accelerates
- **Damped Harmonic Spring Integrator (`spring_slot_set` / `spring_slot_step` / `spring_slot_is_settled`)**: 8 fixed-memory spring channels running 4x sub-stepped semi-implicit Euler integration without JS heap allocations.
- **Touch & Sheet Gesture Math (`rubber_band_offset`, `velocity_ema`, `momentum_project`, `snap_sheet_target`)**: Smooth rubber-band swipe clamping and velocity-aware bottom-sheet settling paired with GPU `translate3d` compositing.
- **Bidirectional Chat Windowing (`compute_window_start`, `compute_window_end`)**: Deterministic index bounds around `lastReadMessageId`.
- **Zero-Alloc Memory Kernels (`fnv1a_hash32`, `score_query_match_utf8`, `downsample_waveform_peaks`)**: Fast FNV-1a hashing, case-insensitive fuzzy query scoring, and audio waveform peak quantization via the shared 32 KB scratch buffer (`wasm_scratch_ptr`).

## Build
```bash
npm run wasm:build
```
Outputs `public/wasm/nexium_physics.wasm` (copied to `dist/wasm/nexium_physics.wasm` during `npm run build`).
