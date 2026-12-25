mod win32_cpu;

use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::sync::Arc;

use nexium_engine::desktop_host::{run_cli_host, CpuHardwareSnapshot, HostBridge};
use nexium_engine::power::PowerStatusSnapshot;

struct WindowsHostBridge;

impl HostBridge for WindowsHostBridge {
    fn platform_name(&self) -> &'static str {
        "windows-native"
    }

    fn rust_core_version(&self) -> &'static str {
        "NEXIUM-WIN64-RUST-1.0.0"
    }

    fn c_core_version(&self) -> &'static str {
        "NEXIUM-WIN64-ASM-1.0.0"
    }

    fn audit_tag(&self) -> &'static str {
        "WIN64"
    }

    fn vault_dir(&self) -> String {
        if let Ok(local_app) = env::var("LOCALAPPDATA") {
            return PathBuf::from(local_app).join("NEXCHAT").display().to_string();
        }
        if let Ok(cur) = env::current_dir() {
            return cur.join(".nexchat_vault").display().to_string();
        }
        ".nexchat_vault".to_string()
    }

    fn query_cpu_profile(&self) -> CpuHardwareSnapshot {
        win32_cpu::query_cpu_profile()
    }

    fn set_foreground_boost(&self, active: bool) -> i32 {
        win32_cpu::set_foreground_boost(active)
    }

    fn trim_working_set(&self) -> bool {
        win32_cpu::trim_working_set()
    }

    fn compute_waveform_peaks(&self, samples: &[f32], bar_count: usize) -> Vec<i32> {
        win32_cpu::compute_waveform_peaks_sse2(samples, bar_count)
    }

    fn query_power_status(&self) -> PowerStatusSnapshot {
        win32_cpu::query_power_status()
    }

    fn launch_app_window(&self, url: &str, vault_dir: &str) {
        if let Some(browser) = win32_cpu::find_edge_browser_exe() {
            let profile_dir = PathBuf::from(vault_dir).join("webview_profile");
            let _ = fs::create_dir_all(&profile_dir);
            let mut cmd = Command::new(&browser);
            cmd.arg(format!("--app={}", url))
                .arg(format!("--user-data-dir={}", profile_dir.display()))
                .arg("--no-first-run")
                .arg("--disable-background-networking");
            if let Ok(child) = cmd.spawn() {
                win32_cpu::register_webview_child_pid(child.id());
            }
        }
    }
}

fn main() {
    run_cli_host(Arc::new(WindowsHostBridge), 18493);
}
