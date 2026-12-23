use std::env;
use std::path::PathBuf;
use std::process::Command;

fn pick_tool(candidates: &[&str]) -> String {
    for c in candidates {
        if Command::new(c).arg("--version").output().is_ok() {
            return c.to_string();
        }
    }
    panic!("Required Linux native compiler/archiver tool not found in PATH: {:?}", candidates);
}

fn main() {
    println!("cargo:rerun-if-changed=asm/nexium_linux_asm.S");
    println!("cargo:rerun-if-changed=c/nexium_linux_sys.c");

    let target_os = env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    if target_os != "linux" {
        panic!("nexium_desktop_linux only builds for Linux targets (got '{}')", target_os);
    }

    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let out_dir = PathBuf::from(env::var("OUT_DIR").unwrap());
    let cc = env::var("CC").unwrap_or_else(|_| pick_tool(&["clang", "cc", "gcc"]));
    let ar = env::var("AR").unwrap_or_else(|_| pick_tool(&["llvm-ar", "ar"]));

    let asm_src = manifest_dir.join("asm").join("nexium_linux_asm.S");
    let c_src = manifest_dir.join("c").join("nexium_linux_sys.c");
    let asm_obj = out_dir.join("nexium_linux_asm.o");
    let c_obj = out_dir.join("nexium_linux_sys.o");
    let lib_out = out_dir.join("libnexium_linux_sys.a");

    let s1 = Command::new(&cc)
        .args(["-O3", "-fPIC", "-c"])
        .arg(&asm_src)
        .arg("-o")
        .arg(&asm_obj)
        .status()
        .expect("Failed spawning C compiler for Linux assembly");
    if !s1.success() {
        panic!("Linux assembly compilation failed with exit {:?}", s1.code());
    }

    let s2 = Command::new(&cc)
        .args(["-O3", "-fPIC", "-Wall", "-Wextra", "-c"])
        .arg(&c_src)
        .arg("-o")
        .arg(&c_obj)
        .status()
        .expect("Failed spawning C compiler for nexium_linux_sys.c");
    if !s2.success() {
        panic!("nexium_linux_sys.c compilation failed with exit {:?}", s2.code());
    }

    let s3 = Command::new(&ar)
        .arg("rcs")
        .arg(&lib_out)
        .arg(&asm_obj)
        .arg(&c_obj)
        .status()
        .expect("Failed running ar to package libnexium_linux_sys.a");
    if !s3.success() {
        panic!("Archiver failed for libnexium_linux_sys.a");
    }

    println!("cargo:rustc-link-search=native={}", out_dir.display());
    println!("cargo:rustc-link-lib=static=nexium_linux_sys");
}
