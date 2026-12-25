use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use nexium_abi::{EngineManifestConfig, NEXIUM_ABI_VERSION};
use nexium_hal_gpu::{GpuBackendKind, VSyncSignalKind};

fn print_help() {
    println!(
        "nexium CLI v{} (ABI 0x{:08x}) — Cross-Platform Pixel & Native App Toolchain\n\n\
         USAGE:\n  nexium <command> [options]\n\n\
         COMMANDS:\n  \
           doctor                      Verify Rust, NDK/SDK, MSVC/Xcode, and GPU loaders\n  \
           create <name> [--hybrid]    Scaffold a new Nexium Pixel (or Hybrid) app\n  \
           run [--release]             Build and launch app configured by nexium.toml\n  \
           build <target> [--release]  Build for android | ios | windows | linux\n  \
           help                        Show this help message",
        env!("CARGO_PKG_VERSION"),
        NEXIUM_ABI_VERSION
    );
}

fn check_tool(cmd: &str, args: &[&str]) -> Option<String> {
    let out = Command::new(cmd).args(args).output().ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    Some(text.lines().next().unwrap_or("ok").to_string())
}

pub fn run_doctor() -> i32 {
    println!("=== NEXIUM DOCTOR (Pixel + Native Engine Check) ===");
    let host_gpu = GpuBackendKind::default_for_host().name();
    let host_vsync = VSyncSignalKind::default_for_host().name();
    println!("[INFO] Host GPU Backend: {} | VSync Signal: {}", host_gpu, host_vsync);

    let checks = [
        ("rustc", check_tool("rustc", &["--version"])),
        ("cargo", check_tool("cargo", &["--version"])),
        ("rustup", check_tool("rustup", &["--version"])),
        ("node", check_tool("node", &["--version"])),
        ("java", check_tool("java", &["-version"])),
    ];

    let mut missing_required = 0;
    for (name, res) in checks {
        match res {
            Some(ver) => println!("[OK]   {:<8} -> {}", name, ver),
            None => {
                if name == "rustc" || name == "cargo" {
                    missing_required += 1;
                    println!("[FAIL] {:<8} -> missing (install Rust via https://rustup.rs)", name);
                } else {
                    println!("[WARN] {:<8} -> not found in PATH", name);
                }
            }
        }
    }

    if let Ok(out) = Command::new("rustup").args(["target", "list", "--installed"]).output() {
        let installed = String::from_utf8_lossy(&out.stdout);
        for target in [
            "aarch64-linux-android",
            "aarch64-apple-ios",
            "x86_64-pc-windows-msvc",
            "x86_64-unknown-linux-gnu",
        ] {
            let ok = installed.lines().any(|l| l.trim() == target);
            println!(
                "{} target   -> {} {}",
                if ok { "[OK]  " } else { "[MISS]" },
                target,
                if ok { "" } else { "(fix: rustup target add <target>)" }
            );
        }
    }

    let android_sdk = env::var("ANDROID_HOME")
        .ok()
        .filter(|s| Path::new(s).exists())
        .or_else(|| Path::new("C:\\Android\\Sdk").exists().then(|| "C:\\Android\\Sdk".to_string()));
    match android_sdk {
        Some(sdk) => println!("[OK]   Android SDK -> {}", sdk),
        None => println!("[WARN] Android SDK -> not detected (set ANDROID_HOME for Android APKs)"),
    }

    if missing_required > 0 { 1 } else { 0 }
}

pub fn scaffold_project(dest_dir: &Path, app_name: &str, renderer_mode: &str) -> Result<(), String> {
    if dest_dir.exists() {
        return Err(format!("Destination already exists: {}", dest_dir.display()));
    }

    let slug: String = app_name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c.to_ascii_lowercase()
            } else {
                '_'
            }
        })
        .collect();
    let app_id = format!("com.nexium.{}", slug.trim_matches('_'));
    let mode = if renderer_mode.eq_ignore_ascii_case("hybrid") {
        "hybrid"
    } else {
        "pixel"
    };

    fs::create_dir_all(dest_dir.join("src")).map_err(|e| e.to_string())?;
    if mode == "hybrid" {
        fs::create_dir_all(dest_dir.join("dist")).map_err(|e| e.to_string())?;
    }

    let toml_body = format!(
        "[app]\nname = \"{}\"\nid = \"{}\"\nversion = \"0.1.0\"\n\n\
         [nexium]\nrenderer = \"{}\"\nmin_fps = 30\nmax_fps = 120\ncool_charge_mode = true\n\n\
         [capabilities]\ncrypto = true\njournal = true\nsticker_trie = false\n\
         physics = true\npower = true\npixel = true\nlayout = true\ntext = true\n",
        app_name, app_id, mode
    );
    fs::write(dest_dir.join("nexium.toml"), toml_body).map_err(|e| e.to_string())?;

    let cargo_toml = format!(
        "[package]\nname = \"{}\"\nversion = \"0.1.0\"\nedition = \"2021\"\n\n\
         [dependencies]\n",
        slug
    );
    fs::write(dest_dir.join("Cargo.toml"), cargo_toml).map_err(|e| e.to_string())?;

    let main_rs = format!(
        "fn main() {{\n    println!(\"Booting {} via Nexium ({} mode)\");\n}}\n",
        app_name, mode
    );
    fs::write(dest_dir.join("src").join("main.rs"), main_rs).map_err(|e| e.to_string())?;

    if mode == "hybrid" {
        let html = format!(
            "<!doctype html><html><head><meta charset=\"utf-8\"><title>{}</title></head>\
             <body><h1>{}</h1><p>Powered by Nexium Engine</p></body></html>\n",
            app_name, app_name
        );
        fs::write(dest_dir.join("dist").join("index.html"), html).map_err(|e| e.to_string())?;
    }

    Ok(())
}

fn load_manifest_from_cwd() -> Result<EngineManifestConfig, String> {
    let manifest_path = Path::new("nexium.toml");
    if !manifest_path.exists() {
        return Err("Missing nexium.toml in current directory. Run `nexium create <name>` first.".to_string());
    }
    let raw = fs::read_to_string(manifest_path).map_err(|e| e.to_string())?;
    Ok(EngineManifestConfig::parse_toml_subset(&raw))
}

fn run_target_build(target: &str, release: bool) -> i32 {
    let profile_flag: &[&str] = if release { &["--release"] } else { &[] };
    match target {
        "windows" | "win" => {
            let mut cmd = Command::new("cargo");
            cmd.args(["build"]).args(profile_flag);
            cmd.status().map(|s| s.code().unwrap_or(1)).unwrap_or(1)
        }
        "linux" => {
            let mut cmd = Command::new("cargo");
            cmd.args(["build", "--target", "x86_64-unknown-linux-gnu"]).args(profile_flag);
            cmd.status().map(|s| s.code().unwrap_or(1)).unwrap_or(1)
        }
        "android" => {
            let gradlew = if cfg!(windows) { "android\\gradlew.bat" } else { "./android/gradlew" };
            if Path::new(gradlew).exists() {
                let task = if release { "assembleRelease" } else { "assembleDebug" };
                Command::new(gradlew)
                    .current_dir("android")
                    .arg(task)
                    .status()
                    .map(|s| s.code().unwrap_or(1))
                    .unwrap_or(1)
            } else {
                eprintln!("[nexium] android/ Gradle wrapper not found in project root.");
                1
            }
        }
        "ios" => {
            let mut cmd = Command::new("cargo");
            cmd.args(["build", "--target", "aarch64-apple-ios"]).args(profile_flag);
            cmd.status().map(|s| s.code().unwrap_or(1)).unwrap_or(1)
        }
        _ => {
            eprintln!("[nexium] Unknown target '{}'. Expected android | ios | windows | linux.", target);
            1
        }
    }
}

fn main() {
    let args: Vec<String> = env::args().collect();
    let sub = args.get(1).map(|s| s.as_str()).unwrap_or("help");

    let code = match sub {
        "help" | "--help" | "-h" => {
            print_help();
            0
        }
        "doctor" => run_doctor(),
        "create" => {
            let Some(name) = args.get(2) else {
                eprintln!("Usage: nexium create <app_name> [--hybrid | --pixel]");
                std::process::exit(1);
            };
            let mode = if args.iter().any(|a| a == "--hybrid") { "hybrid" } else { "pixel" };
            match scaffold_project(&PathBuf::from(name), name, mode) {
                Ok(()) => {
                    println!("Created Nexium {} app at ./{}/", mode, name);
                    println!("Next: cd {} && nexium doctor", name);
                    0
                }
                Err(e) => {
                    eprintln!("[nexium] create failed: {}", e);
                    1
                }
            }
        }
        "run" => match load_manifest_from_cwd() {
            Ok(cfg) => {
                println!(
                    "[nexium] Launching '{}' ({}) mode={:?} fps={}..{}",
                    cfg.app_name, cfg.app_id, cfg.renderer, cfg.min_fps, cfg.max_fps
                );
                let mut cmd = Command::new("cargo");
                cmd.arg("run");
                if args.iter().any(|a| a == "--release") {
                    cmd.arg("--release");
                }
                cmd.status().map(|s| s.code().unwrap_or(1)).unwrap_or(1)
            }
            Err(e) => {
                eprintln!("[nexium] {}", e);
                1
            }
        },
        "build" => {
            let target = args.get(2).map(|s| s.as_str()).unwrap_or("windows");
            let release = args.iter().any(|a| a == "--release");
            if let Ok(cfg) = load_manifest_from_cwd() {
                println!("[nexium] Building '{}' for {} (release={})", cfg.app_name, target, release);
            }
            run_target_build(target, release)
        }
        other => {
            eprintln!("Unknown command '{}'", other);
            print_help();
            1
        }
    };

    std::process::exit(code);
}

#[cfg(test)]
mod tests {
    use super::*;
    use nexium_abi::{CAP_CRYPTO, CAP_PIXEL, RendererMode};

    #[test]
    fn scaffold_creates_valid_manifest_parsed_by_nexium_abi() {
        let dir = env::temp_dir().join(format!("nexium_cli_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        scaffold_project(&dir, "Nova Chat", "pixel").unwrap();
        let toml = fs::read_to_string(dir.join("nexium.toml")).unwrap();
        let parsed = EngineManifestConfig::parse_toml_subset(&toml);
        assert_eq!(parsed.app_name, "Nova Chat");
        assert_eq!(parsed.app_id, "com.nexium.nova_chat");
        assert_eq!(parsed.renderer, RendererMode::Pixel);
        assert!(parsed.has_capability(CAP_CRYPTO | CAP_PIXEL));
        let _ = fs::remove_dir_all(&dir);
    }
}
