$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$msvcBin = "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Tools\MSVC\14.44.35207\bin\Hostx64\x64"
$msvcLib = "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Tools\MSVC\14.44.35207\lib\x64"
$winLibs = Join-Path $repoRoot "backend\rust_core\.win_libs"

if (-not (Test-Path $msvcBin)) { throw "MSVC Hostx64 linker folder not found: $msvcBin" }
if (-not (Test-Path $winLibs)) { throw "Windows import libs folder not found: $winLibs" }

$env:PATH = "$msvcBin;$env:USERPROFILE\.cargo\bin;C:\Program Files\LLVM\bin;$env:PATH"
$env:LIB = "$msvcLib;$winLibs"

Write-Host "[nexium-win] Building shared Rust engine (cdylib)..."
cargo build --manifest-path (Join-Path $repoRoot "crates\nexium_engine\Cargo.toml") --release
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[nexium-win] Building Windows native desktop host (Rust + Win32 + x64 ASM)..."
cargo build --manifest-path (Join-Path $repoRoot "crates\nexium_desktop_win\Cargo.toml") --release
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$exeSrc = Join-Path $repoRoot "crates\nexium_desktop_win\target\release\nexium_desktop_win.exe"
$dllSrc = Join-Path $repoRoot "target\release\nexium_engine.dll"
if (-not (Test-Path $dllSrc)) { $dllSrc = Join-Path $repoRoot "crates\nexium_engine\target\release\nexium_engine.dll" }
$outDir = Join-Path $repoRoot "dist-desktop"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

Copy-Item -Force $exeSrc (Join-Path $outDir "NEXCHAT_Desktop.exe")
Copy-Item -Force $dllSrc (Join-Path $outDir "nexium_engine.dll")

Write-Host "[nexium-win] Running native host --audit..."
& (Join-Path $outDir "NEXCHAT_Desktop.exe") --audit
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Get-Item (Join-Path $outDir "NEXCHAT_Desktop.exe"), (Join-Path $outDir "nexium_engine.dll") | Select-Object Name, Length
