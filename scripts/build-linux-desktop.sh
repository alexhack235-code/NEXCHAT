#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

echo "[nexium-linux] Building shared Rust engine + Linux native desktop host..."
cargo test --manifest-path "crates/nexium_engine/Cargo.toml"
cargo build --manifest-path "crates/nexium_engine/Cargo.toml" --release
cargo build --manifest-path "crates/nexium_desktop_linux/Cargo.toml" --release

BIN_SRC="$REPO_ROOT/crates/nexium_desktop_linux/target/release/nexium_desktop_linux"
OUT_DIR="$REPO_ROOT/dist-linux"
mkdir -p "$OUT_DIR"

cp -f "$BIN_SRC" "$OUT_DIR/NEXCHAT_Desktop"
chmod +x "$OUT_DIR/NEXCHAT_Desktop"

echo "[nexium-linux] Running native Linux host --audit..."
"$OUT_DIR/NEXCHAT_Desktop" --audit

if [ -d "$REPO_ROOT/dist" ]; then
  rm -rf "$OUT_DIR/dist"
  cp -r "$REPO_ROOT/dist" "$OUT_DIR/dist"
fi

echo "[nexium-linux] Built: $OUT_DIR/NEXCHAT_Desktop"
ls -lh "$OUT_DIR/NEXCHAT_Desktop"
