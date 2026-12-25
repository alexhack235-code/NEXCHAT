mod linux_sys;

use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::sync::Arc;

use nexium_engine::desktop_host::{run_cli_host, CpuHardwareSnapshot, HostBridge};
use nexium_engine::power::PowerStatusSnapshot;

struct LinuxHostBridge;

impl HostBridge for LinuxHostBridge {
    fn platform_name(&self) -> &'static str {
        "linux-native"
    }

    fn rust_core_version(&self) -> &'static str {
        "NEXIUM-LINUX-RUST-1.0.0"
    }

    fn c_core_version(&self) -> &'static str {
        "NEXIUM-LINUX-ASM-1.0.0"
    }

    fn audit_tag(&self) -> &'static str {
        "LINUX"
    }

    fn vault_dir(&self) -> String {
        if let Ok(xdg) = env::var("XDG_DATA_HOME") {
            if !xdg.is_empty() {
                return PathBuf::from(xdg).join("NEXCHAT").display().to_string();
            }
        }
        if let Ok(home) = env::var("HOME") {
            if !home.is_empty() {
                return PathBuf::from(home)
                    .join(".local")
                    .join("share")
                    .join("NEXCHAT")
                    .display()
                    .to_string();
            }
        }
        if let Ok(cur) = env::current_dir() {
            return cur.join(".nexchat_vault").display().to_string();
        }
        ".nexchat_vault".to_string()
    }

    fn query_cpu_profile(&self) -> CpuHardwareSnapshot {
        linux_sys::query_cpu_profile()
    }

    fn set_foreground_boost(&self, active: bool) -> i32 {
        linux_sys::set_foreground_boost(active)
    }

    fn trim_working_set(&self) -> bool {
        linux_sys::trim_working_set()
    }

    fn compute_waveform_peaks(&self, samples: &[f32], bar_count: usize) -> Vec<i32> {
        linux_sys::compute_waveform_peaks_simd(samples, bar_count)
    }

    fn query_power_status(&self) -> PowerStatusSnapshot {
        linux_sys::query_power_status()
    }

    fn launch_app_window(&self, url: &str, vault_dir: &str) {
        if let Some((browser, is_chromium)) = linux_sys::find_linux_browser_exe() {
            let mut cmd = Command::new(browser);
            if is_chromium {
                let profile_dir = PathBuf::from(vault_dir).join("webview_profile");
                let _ = fs::create_dir_all(&profile_dir);
                cmd.arg(format!("--app={}", url))
                    .arg(format!("--user-data-dir={}", profile_dir.display()))
                    .arg("--no-first-run")
                    .arg("--disable-background-networking");
            } else {
                cmd.arg(url);
            }
            let _ = cmd.spawn();
        }
    }
}

fn main() {
    run_cli_host(Arc::new(LinuxHostBridge), 18494);
}
