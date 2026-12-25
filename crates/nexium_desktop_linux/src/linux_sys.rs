use std::env;
use std::os::raw::c_int;
use std::path::PathBuf;
use nexium_engine::desktop_host::{classify_tier, CpuHardwareSnapshot};
use nexium_engine::power::PowerStatusSnapshot;

extern "C" {
    fn nex_linux_rdtsc() -> u64;
    fn nex_linux_cpuid_flags() -> u32;
    fn nex_linux_simd_peak_abs_f32(ptr: *const f32, count: c_int) -> f32;
    fn nex_linux_query_sys(
        out_pid: *mut u32,
        out_cores: *mut u32,
        out_page_size: *mut u32,
        out_total_ram_mb: *mut u64,
        out_avail_ram_mb: *mut u64,
        out_mem_load_pct: *mut u32,
    );
    fn nex_linux_set_priority(active: i32) -> i32;
    fn nex_linux_trim_memory() -> i32;
    fn nex_linux_query_power(out_ac: *mut i32, out_pct: *mut i32, out_temp: *mut i32);
}

pub fn query_power_status() -> PowerStatusSnapshot {
    let mut ac: i32 = 0;
    let mut pct: i32 = 255;
    let mut temp: i32 = -1;
    unsafe { nex_linux_query_power(&mut ac, &mut pct, &mut temp); }
    PowerStatusSnapshot {
        charging: ac != 0,
        battery_pct: pct.clamp(0, 255) as u8,
        temp_deci_c: temp,
        source: "linux-sysfs-c",
    }
}

pub fn query_cpu_profile() -> CpuHardwareSnapshot {
    let mut pid: u32 = 0;
    let mut cpu_cores: u32 = 1;
    let mut page_size_bytes: u32 = 4096;
    let mut total_ram_mb: u64 = 0;
    let mut avail_ram_mb: u64 = 0;
    let mut memory_load_pct: u32 = 0;

    unsafe {
        nex_linux_query_sys(
            &mut pid,
            &mut cpu_cores,
            &mut page_size_bytes,
            &mut total_ram_mb,
            &mut avail_ram_mb,
            &mut memory_load_pct,
        );
    }

    let flags = unsafe { nex_linux_cpuid_flags() };
    let rdtsc = unsafe { nex_linux_rdtsc() };
    let (tier, recommended_low_end) = classify_tier(total_ram_mb, cpu_cores);
    let arch = if cfg!(target_arch = "aarch64") {
        "aarch64-linux"
    } else {
        "x86_64-linux"
    };

    CpuHardwareSnapshot {
        arch,
        pid,
        cpu_cores: cpu_cores.max(1),
        sse2: (flags & 1) != 0,
        neon: (flags & 16) != 0,
        aes_ni: (flags & 2) != 0,
        avx: (flags & 4) != 0,
        avx2: (flags & 8) != 0,
        total_ram_mb,
        avail_ram_mb,
        memory_load_pct,
        page_size_bytes: page_size_bytes.max(4096),
        rdtsc,
        tier,
        recommended_low_end,
    }
}

pub fn set_foreground_boost(active: bool) -> i32 {
    unsafe { nex_linux_set_priority(if active { 1 } else { 0 }) }
}

pub fn trim_working_set() -> bool {
    unsafe { nex_linux_trim_memory() != 0 }
}

pub fn compute_waveform_peaks_simd(samples: &[f32], bar_count: usize) -> Vec<i32> {
    let bc = bar_count.clamp(1, 256);
    if samples.is_empty() {
        return vec![16; bc];
    }
    let len = samples.len();
    let mut out = Vec::with_capacity(bc);
    for b in 0..bc {
        let s0 = (b * len) / bc;
        let mut s1 = ((b + 1) * len) / bc;
        if s1 <= s0 {
            s1 = (s0 + 1).min(len);
        }
        let slice = &samples[s0..s1];
        let peak = unsafe { nex_linux_simd_peak_abs_f32(slice.as_ptr(), slice.len() as c_int) }
            .clamp(0.0, 1.0);
        out.push((peak * 88.0 + 12.0) as i32);
    }
    out
}

pub fn find_linux_browser_exe() -> Option<(&'static str, bool)> {
    let path_env = env::var("PATH").unwrap_or_default();
    let candidates = [
        ("google-chrome", true),
        ("chromium", true),
        ("chromium-browser", true),
        ("brave-browser", true),
        ("microsoft-edge", true),
        ("xdg-open", false),
    ];
    for (bin, is_chromium) in candidates {
        for dir in env::split_paths(&path_env) {
            let full: PathBuf = dir.join(bin);
            if full.is_file() {
                return Some((bin, is_chromium));
            }
        }
    }
    None
}
