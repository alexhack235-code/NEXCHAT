#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

if [ "$(uname -s)" != "Darwin" ]; then
  echo "[nexium-ios] Must run on macOS (Xcode SDK required for Apple Mach-O linking)."
  exit 1
fi

IOS_MIN="${IPHONEOS_DEPLOYMENT_TARGET:-15.0}"
OUT_BASE="$REPO_ROOT/ios/App/NativeLibs"
mkdir -p "$OUT_BASE/iphoneos" "$OUT_BASE/iphonesimulator" "$OUT_BASE/include"

cp -f "$REPO_ROOT/crates/nexium_engine/include/nexium_engine.h" "$OUT_BASE/include/nexium_engine.h"
cp -f "$REPO_ROOT/crates/nexium_ios/include/nexium_ios_core.h" "$OUT_BASE/include/nexium_ios_core.h"

echo "[nexium-ios] Ensuring Rust iOS targets..."
rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios

echo "[nexium-ios] Building crates/nexium_engine staticlib for iphoneos + simulator..."
cargo test --manifest-path "crates/nexium_engine/Cargo.toml"
IPHONEOS_DEPLOYMENT_TARGET="$IOS_MIN" cargo build --manifest-path "crates/nexium_engine/Cargo.toml" --target aarch64-apple-ios --release
IPHONEOS_DEPLOYMENT_TARGET="$IOS_MIN" cargo build --manifest-path "crates/nexium_engine/Cargo.toml" --target aarch64-apple-ios-sim --release
IPHONEOS_DEPLOYMENT_TARGET="$IOS_MIN" cargo build --manifest-path "crates/nexium_engine/Cargo.toml" --target x86_64-apple-ios --release

cp -f "crates/nexium_engine/target/aarch64-apple-ios/release/libnexium_engine.a" "$OUT_BASE/iphoneos/libnexium_engine.a"
lipo -create \
  "crates/nexium_engine/target/aarch64-apple-ios-sim/release/libnexium_engine.a" \
  "crates/nexium_engine/target/x86_64-apple-ios/release/libnexium_engine.a" \
  -output "$OUT_BASE/iphonesimulator/libnexium_engine.a"

compile_ios_c_asm() {
  local sdk="$1"
  local arch="$2"
  local suffix="$3"
  local workdir="$OUT_BASE/.obj_${sdk}_${arch}"
  mkdir -p "$workdir"
  xcrun --sdk "$sdk" clang -arch "$arch" -miphoneos-version-min="$IOS_MIN" \
    -O3 -I"$OUT_BASE/include" -c "$REPO_ROOT/crates/nexium_ios/asm/nexium_ios_arm64.S" -o "$workdir/asm.o"
  xcrun --sdk "$sdk" clang -arch "$arch" -miphoneos-version-min="$IOS_MIN" \
    -O3 -Wall -Wextra -I"$OUT_BASE/include" -c "$REPO_ROOT/crates/nexium_ios/c/nexium_ios_core.c" -o "$workdir/core.o"
  xcrun --sdk "$sdk" libtool -static -o "$OUT_BASE/${suffix}" "$workdir/asm.o" "$workdir/core.o"
}

echo "[nexium-ios] Building C + ARM64 NEON / x64 Mach-O assembly libraries..."
compile_ios_c_asm "iphoneos" "arm64" "iphoneos/libnexium_ios_core.a"
compile_ios_c_asm "iphonesimulator" "arm64" "iphonesimulator/libnexium_ios_core_arm64.a"
compile_ios_c_asm "iphonesimulator" "x86_64" "iphonesimulator/libnexium_ios_core_x86_64.a"
lipo -create \
  "$OUT_BASE/iphonesimulator/libnexium_ios_core_arm64.a" \
  "$OUT_BASE/iphonesimulator/libnexium_ios_core_x86_64.a" \
  -output "$OUT_BASE/iphonesimulator/libnexium_ios_core.a"
rm -f "$OUT_BASE/iphonesimulator/libnexium_ios_core_arm64.a" "$OUT_BASE/iphonesimulator/libnexium_ios_core_x86_64.a"

echo "[nexium-ios] Creating combined XCFramework..."
rm -rf "$OUT_BASE/NexiumEngine.xcframework"
xcodebuild -create-xcframework \
  -library "$OUT_BASE/iphoneos/libnexium_engine.a" -headers "$OUT_BASE/include" \
  -library "$OUT_BASE/iphonesimulator/libnexium_engine.a" -headers "$OUT_BASE/include" \
  -output "$OUT_BASE/NexiumEngine.xcframework"

ls -lh "$OUT_BASE/iphoneos/" "$OUT_BASE/iphonesimulator/"
