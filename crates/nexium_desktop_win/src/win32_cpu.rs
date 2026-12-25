use std::os::raw::{c_int, c_ulong, c_void};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use nexium_engine::desktop_host::{classify_tier, CpuHardwareSnapshot};
use nexium_engine::power::PowerStatusSnapshot;

static WEBVIEW_CHILD_PID: AtomicU32 = AtomicU32::new(0);

const PROCESS_SET_QUOTA: DWORD = 0x0100;
const PROCESS_QUERY_LIMITED_INFORMATION: DWORD = 0x1000;

pub fn register_webview_child_pid(pid: u32) {
    WEBVIEW_CHILD_PID.store(pid, Ordering::Relaxed);
}

type HANDLE = *mut c_void;
type DWORD = c_ulong;
type BOOL = c_int;

#[repr(C)]
pub struct MemoryStatusEx {
    pub dw_length: DWORD,
    pub dw_memory_load: DWORD,
    pub ull_total_phys: u64,
    pub ull_avail_phys: u64,
    pub ull_total_page_file: u64,
    pub ull_avail_page_file: u64,
    pub ull_total_virtual: u64,
    pub ull_avail_virtual: u64,
    pub ull_avail_extended_virtual: u64,
}

#[repr(C)]
pub struct SystemInfo {
    pub w_processor_architecture: u16,
    pub w_reserved: u16,
    pub dw_page_size: DWORD,
    pub lp_minimum_application_address: *mut c_void,
    pub lp_maximum_application_address: *mut c_void,
    pub dw_active_processor_mask: usize,
    pub dw_number_of_processors: DWORD,
    pub dw_processor_type: DWORD,
    pub dw_allocation_granularity: DWORD,
    pub w_processor_level: u16,
    pub w_processor_revision: u16,
}

const NORMAL_PRIORITY_CLASS: DWORD = 0x0000_0020;
const BELOW_NORMAL_PRIORITY_CLASS: DWORD = 0x0000_4000;
const ABOVE_NORMAL_PRIORITY_CLASS: DWORD = 0x0000_8000;

extern "system" {
    fn GetCurrentProcess() -> HANDLE;
    fn GetCurrentProcessId() -> DWORD;
    fn SetPriorityClass(h_process: HANDLE, dw_priority_class: DWORD) -> BOOL;
    fn SetProcessWorkingSetSizeEx(
        h_process: HANDLE,
        dw_minimum_working_set_size: usize,
        dw_maximum_working_set_size: usize,
        flags: DWORD,
    ) -> BOOL;
    fn GlobalMemoryStatusEx(lp_buffer: *mut MemoryStatusEx) -> BOOL;
    fn GetSystemInfo(lp_system_info: *mut SystemInfo);
    fn OpenProcess(dw_desired_access: DWORD, b_inherit_handle: BOOL, dw_process_id: DWORD) -> HANDLE;
    fn CloseHandle(h_object: HANDLE) -> BOOL;
    fn GetSystemPowerStatus(lp_system_power_status: *mut SystemPowerStatus) -> BOOL;
}

#[repr(C)]
pub struct SystemPowerStatus {
    pub ac_line_status: u8,
    pub battery_flag: u8,
    pub battery_life_percent: u8,
    pub system_status_flag: u8,
    pub battery_life_time: DWORD,
    pub battery_full_life_time: DWORD,
}

extern "C" {
    pub fn nex_x64_rdtsc() -> u64;
    pub fn nex_x64_cpuid_flags() -> u32;
    pub fn nex_x64_sse2_peak_abs_f32(ptr: *const f32, count: c_int) -> f32;
    pub fn nex_x64_classify_thermal_mask(ac_online: c_int, battery_pct: c_int, temp_deci_c: c_int) -> u32;
}

pub fn query_cpu_profile() -> CpuHardwareSnapshot {
    let mut mem = MemoryStatusEx {
        dw_length: std::mem::size_of::<MemoryStatusEx>() as DWORD,
        dw_memory_load: 0,
        ull_total_phys: 0,
        ull_avail_phys: 0,
        ull_total_page_file: 0,
        ull_avail_page_file: 0,
        ull_total_virtual: 0,
        ull_avail_virtual: 0,
        ull_avail_extended_virtual: 0,
    };
    let mut sys = SystemInfo {
        w_processor_architecture: 0,
        w_reserved: 0,
        dw_page_size: 4096,
        lp_minimum_application_address: std::ptr::null_mut(),
        lp_maximum_application_address: std::ptr::null_mut(),
        dw_active_processor_mask: 0,
        dw_number_of_processors: 1,
        dw_processor_type: 0,
        dw_allocation_granularity: 0,
        w_processor_level: 0,
        w_processor_revision: 0,
    };

    unsafe {
        GlobalMemoryStatusEx(&mut mem);
        GetSystemInfo(&mut sys);
    }

    let flags = unsafe { nex_x64_cpuid_flags() };
    let rdtsc = unsafe { nex_x64_rdtsc() };
    let pid = unsafe { GetCurrentProcessId() };

    let total_ram_mb = mem.ull_total_phys / (1024 * 1024);
    let avail_ram_mb = mem.ull_avail_phys / (1024 * 1024);
    let cpu_cores = sys.dw_number_of_processors.max(1);

    let (tier, recommended_low_end) = classify_tier(total_ram_mb, cpu_cores);

    CpuHardwareSnapshot {
        arch: "x86_64-windows",
        pid,
        cpu_cores,
        sse2: (flags & 1) != 0,
        neon: false,
        aes_ni: (flags & 2) != 0,
        avx: (flags & 4) != 0,
        avx2: (flags & 8) != 0,
        total_ram_mb,
        avail_ram_mb,
        memory_load_pct: mem.dw_memory_load,
        page_size_bytes: sys.dw_page_size,
        rdtsc,
        tier,
        recommended_low_end,
    }
}

pub fn set_foreground_boost(active: bool) -> i32 {
    let cls = if active {
        ABOVE_NORMAL_PRIORITY_CLASS
    } else {
        BELOW_NORMAL_PRIORITY_CLASS
    };
    let ok = unsafe { SetPriorityClass(GetCurrentProcess(), cls) };
    if ok != 0 {
        return cls as i32;
    }
    let fallback = unsafe { SetPriorityClass(GetCurrentProcess(), NORMAL_PRIORITY_CLASS) };
    if fallback != 0 { NORMAL_PRIORITY_CLASS as i32 } else { 0 }
}

pub fn trim_working_set() -> bool {
    let self_ok = unsafe {
        SetProcessWorkingSetSizeEx(GetCurrentProcess(), usize::MAX, usize::MAX, 0) != 0
    };
    let child_pid = WEBVIEW_CHILD_PID.load(Ordering::Relaxed);
    if child_pid > 0 {
        unsafe {
            let h = OpenProcess(
                PROCESS_SET_QUOTA | PROCESS_QUERY_LIMITED_INFORMATION,
                0,
                child_pid,
            );
            if !h.is_null() {
                let _ = SetProcessWorkingSetSizeEx(h, usize::MAX, usize::MAX, 0);
                CloseHandle(h);
            }
        }
    }
    self_ok
}

pub fn compute_waveform_peaks_sse2(samples: &[f32], bar_count: usize) -> Vec<i32> {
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
        let peak = unsafe { nex_x64_sse2_peak_abs_f32(slice.as_ptr(), slice.len() as c_int) }
            .clamp(0.0, 1.0);
        out.push((peak * 88.0 + 12.0) as i32);
    }
    out
}

pub fn query_power_status() -> PowerStatusSnapshot {
    let mut sps = SystemPowerStatus {
        ac_line_status: 255,
        battery_flag: 255,
        battery_life_percent: 255,
        system_status_flag: 0,
        battery_life_time: 0xFFFF_FFFF,
        battery_full_life_time: 0xFFFF_FFFF,
    };
    let ok = unsafe { GetSystemPowerStatus(&mut sps) };
    let ac = if ok != 0 { sps.ac_line_status == 1 || (sps.battery_flag & 8) != 0 } else { false };
    let pct = if ok != 0 && sps.battery_life_percent <= 100 { sps.battery_life_percent } else { 255 };
    let _asm_mask = unsafe { nex_x64_classify_thermal_mask(if ac { 1 } else { 0 }, pct as c_int, -1) };
    PowerStatusSnapshot {
        charging: ac,
        battery_pct: pct,
        temp_deci_c: -1,
        source: "win32-getsystempowerstatus-x64asm",
    }
}

pub fn find_edge_browser_exe() -> Option<PathBuf> {
    let candidates = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    ];
    for c in candidates {
        let p = PathBuf::from(c);
        if p.exists() {
            return Some(p);
        }
    }
    None
}
