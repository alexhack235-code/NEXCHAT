$ErrorActionPreference = "Stop"
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
$env:RUSTUP_USE_CURL = "1"

Write-Host "[Rust WASM] Ensuring wasm32-unknown-unknown target is installed..."
rustup target add wasm32-unknown-unknown
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[Rust WASM] Building nexium_physics (release)..."
cargo build --manifest-path "backend/rust_physics_wasm/Cargo.toml" --target wasm32-unknown-unknown --release
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

New-Item -ItemType Directory -Force -Path "public/wasm" | Out-Null
Copy-Item "backend/rust_physics_wasm/target/wasm32-unknown-unknown/release/nexium_physics.wasm" "public/wasm/nexium_physics.wasm" -Force

$wasmInfo = Get-Item "public/wasm/nexium_physics.wasm"
Write-Host "[Rust WASM] Built $($wasmInfo.FullName) ($($wasmInfo.Length) bytes)."
