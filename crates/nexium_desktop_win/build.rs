use std::env;
use std::path::PathBuf;
use std::process::Command;

fn find_tool(candidates: &[&str]) -> Option<String> {
    for &c in candidates {
        if PathBuf::from(c).exists() {
            return Some(c.to_string());
        }
        if let Ok(out) = Command::new("where").arg(c).output() {
            if out.status.success() {
                if let Some(line) = String::from_utf8_lossy(&out.stdout).lines().next() {
                    let trimmed = line.trim();
                    if !trimmed.is_empty() {
                        return Some(trimmed.to_string());
                    }
                }
            }
        }
    }
    None
}

fn main() {
    println!("cargo:rerun-if-changed=asm/nexium_win_asm.S");

    let target_os = env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    let target_arch = env::var("CARGO_CFG_TARGET_ARCH").unwrap_or_default();
    if target_os != "windows" || target_arch != "x86_64" {
        return;
    }

    let clang = find_tool(&[
        r"C:\Program Files\LLVM\bin\clang.exe",
        "clang.exe",
        "clang",
    ])
    .expect("LLVM clang.exe is required to assemble asm/nexium_win_asm.S");

    let llvm_lib = find_tool(&[
        r"C:\Program Files\LLVM\bin\llvm-lib.exe",
        "llvm-lib.exe",
        r"C:\Program Files\LLVM\bin\llvm-ar.exe",
    ])
    .expect("llvm-lib.exe or llvm-ar.exe is required");

    let out_dir = PathBuf::from(env::var("OUT_DIR").unwrap());
    let obj_path = out_dir.join("nexium_win_asm.obj");
    let lib_path = out_dir.join("nexium_win_asm.lib");

    let status = Command::new(&clang)
        .args([
            "-c",
            "-O3",
            "--target=x86_64-pc-windows-msvc",
            "asm/nexium_win_asm.S",
            "-o",
        ])
        .arg(&obj_path)
        .status()
        .expect("Failed to execute clang for x86_64 ASM");
    assert!(status.success(), "clang failed assembling nexium_win_asm.S");

    let status_lib = if llvm_lib.to_lowercase().contains("llvm-lib") {
        Command::new(&llvm_lib)
            .arg(format!("/OUT:{}", lib_path.display()))
            .arg(&obj_path)
            .status()
    } else {
        Command::new(&llvm_lib)
            .args(["rcs"])
            .arg(&lib_path)
            .arg(&obj_path)
            .status()
    }
    .expect("Failed to package nexium_win_asm.lib");
    assert!(status_lib.success(), "Failed creating nexium_win_asm.lib");

    println!("cargo:rustc-link-search=native={}", out_dir.display());
    println!("cargo:rustc-link-lib=static=nexium_win_asm");
}
