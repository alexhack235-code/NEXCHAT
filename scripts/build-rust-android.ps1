param(
    [switch]$IncludeArmv7
)

$ErrorActionPreference = "Stop"
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
$env:RUSTUP_USE_CURL = "1"

$ndkBin = "C:\Android\Sdk\ndk\28.2.13676358\toolchains\llvm\prebuilt\windows-x86_64\bin"
if (-not (Test-Path $ndkBin)) {
    throw "Android NDK 28.2.13676358 toolchain not found at $ndkBin"
}

Write-Host "[Rust Android] Ensuring aarch64-linux-android target is installed..."
rustup target add aarch64-linux-android
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$env:CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER = "$ndkBin\aarch64-linux-android24-clang.cmd"
$env:CC_aarch64_linux_android = "$ndkBin\aarch64-linux-android24-clang.cmd"
$env:AR_aarch64_linux_android = "$ndkBin\llvm-ar.exe"

Write-Host "[Rust Android] Building arm64-v8a..."
cargo build --manifest-path "backend/rust_android_core/Cargo.toml" --target aarch64-linux-android --release
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$jniArm64 = "android/app/src/main/jniLibs/arm64-v8a"
New-Item -ItemType Directory -Force -Path $jniArm64 | Out-Null
Copy-Item "backend/rust_android_core/target/aarch64-linux-android/release/libnexium_rust_android.so" "$jniArm64/libnexium_rust_android.so" -Force

if ($IncludeArmv7) {
    rustup target add armv7-linux-androideabi
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    $env:CARGO_TARGET_ARMV7_LINUX_ANDROIDEABI_LINKER = "$ndkBin\armv7a-linux-androideabi24-clang.cmd"
    $env:CC_armv7_linux_androideabi = "$ndkBin\armv7a-linux-androideabi24-clang.cmd"
    $env:AR_armv7_linux_androideabi = "$ndkBin\llvm-ar.exe"
    cargo build --manifest-path "backend/rust_android_core/Cargo.toml" --target armv7-linux-androideabi --release
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    $jniArm32 = "android/app/src/main/jniLibs/armeabi-v7a"
    New-Item -ItemType Directory -Force -Path $jniArm32 | Out-Null
    Copy-Item "backend/rust_android_core/target/armv7-linux-androideabi/release/libnexium_rust_android.so" "$jniArm32/libnexium_rust_android.so" -Force
}

Get-ChildItem "android/app/src/main/jniLibs" -Recurse -Filter "*.so" | Select-Object FullName, Length
