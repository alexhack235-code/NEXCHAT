use std::cell::UnsafeCell;
use std::collections::BTreeMap;
use std::mem::{align_of, MaybeUninit};
use std::sync::atomic::{AtomicUsize, Ordering};

pub const NEXIUM_ABI_VERSION: u32 = 0x0002_0000;

pub const CAP_CRYPTO: u64 = 1 << 0;
pub const CAP_JOURNAL: u64 = 1 << 1;
pub const CAP_TRIE: u64 = 1 << 2;
pub const CAP_PHYSICS: u64 = 1 << 3;
pub const CAP_POWER: u64 = 1 << 4;
pub const CAP_PIXEL: u64 = 1 << 5;
pub const CAP_LAYOUT: u64 = 1 << 6;
pub const CAP_TEXT: u64 = 1 << 7;
pub const CAP_CAMERA: u64 = 1 << 8;
pub const CAP_IME: u64 = 1 << 9;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum RendererMode {
    Hybrid = 0,
    Pixel = 1,
}

/// Decoupled application manifest parsed from `nexium.toml` (or built-in defaults)
/// so third-party projects can embed Nexium without editing engine source.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EngineManifestConfig {
    pub app_name: String,
    pub app_id: String,
    pub app_version: String,
    pub vault_subdir: String,
    pub renderer: RendererMode,
    pub min_fps: u32,
    pub max_fps: u32,
    pub cool_charge_mode: bool,
    pub capabilities_mask: u64,
    pub allowed_origins: Vec<String>,
}

impl EngineManifestConfig {
    pub fn generic(app_name: &str, app_id: &str) -> Self {
        Self {
            app_name: app_name.to_string(),
            app_id: app_id.to_string(),
            app_version: "1.0.0".to_string(),
            vault_subdir: app_name
                .chars()
                .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
                .collect(),
            renderer: RendererMode::Pixel,
            min_fps: 30,
            max_fps: 120,
            cool_charge_mode: true,
            capabilities_mask: CAP_CRYPTO
                | CAP_JOURNAL
                | CAP_PHYSICS
                | CAP_POWER
                | CAP_PIXEL
                | CAP_LAYOUT
                | CAP_TEXT,
            allowed_origins: vec![
                "http://127.0.0.1".to_string(),
                "http://localhost".to_string(),
                "capacitor://localhost".to_string(),
            ],
        }
    }

    pub fn nexchat_default() -> Self {
        Self {
            app_name: "NEXCHAT".to_string(),
            app_id: "nexotech.nexapp".to_string(),
            app_version: "1.0.0".to_string(),
            vault_subdir: "NEXCHAT".to_string(),
            renderer: RendererMode::Hybrid,
            min_fps: 30,
            max_fps: 60,
            cool_charge_mode: true,
            capabilities_mask: CAP_CRYPTO
                | CAP_JOURNAL
                | CAP_TRIE
                | CAP_PHYSICS
                | CAP_POWER
                | CAP_PIXEL
                | CAP_LAYOUT
                | CAP_TEXT,
            allowed_origins: vec![
                "http://127.0.0.1".to_string(),
                "http://localhost".to_string(),
                "capacitor://localhost".to_string(),
                "https://nexchat-drab.vercel.app".to_string(),
                "https://nexchat-47326.web.app".to_string(),
                "https://nexchat-47326.firebaseapp.com".to_string(),
            ],
        }
    }

    pub fn parse_toml_subset(toml_src: &str) -> Self {
        let mut cfg = Self::generic("NexiumApp", "com.nexium.app");
        let mut section = String::new();

        for raw_line in toml_src.lines() {
            let line = raw_line.split('#').next().unwrap_or("").trim();
            if line.is_empty() {
                continue;
            }
            if line.starts_with('[') && line.ends_with(']') {
                section = line[1..line.len() - 1].trim().to_ascii_lowercase();
                continue;
            }
            let Some((k, v)) = line.split_once('=') else {
                continue;
            };
            let key = k.trim();
            let val = v.trim();
            let unquoted = |s: &str| s.trim_matches(|c| c == '"' || c == '\'').to_string();

            match (section.as_str(), key) {
                ("app", "name") => {
                    cfg.app_name = unquoted(val);
                    cfg.vault_subdir = cfg
                        .app_name
                        .chars()
                        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
                        .collect();
                }
                ("app", "id") => cfg.app_id = unquoted(val),
                ("app", "version") => cfg.app_version = unquoted(val),
                ("app", "vault_subdir") => cfg.vault_subdir = unquoted(val),
                ("nexium", "renderer") => {
                    cfg.renderer = if unquoted(val).eq_ignore_ascii_case("hybrid") {
                        RendererMode::Hybrid
                    } else {
                        RendererMode::Pixel
                    };
                }
                ("nexium", "min_fps") => {
                    if let Ok(n) = val.parse::<u32>() {
                        cfg.min_fps = n.clamp(15, 120);
                    }
                }
                ("nexium", "max_fps") => {
                    if let Ok(n) = val.parse::<u32>() {
                        cfg.max_fps = n.clamp(cfg.min_fps.max(30), 240);
                    }
                }
                ("nexium", "cool_charge_mode") => {
                    cfg.cool_charge_mode = val.eq_ignore_ascii_case("true");
                }
                ("capabilities", cap_name) => {
                    let enabled = val.eq_ignore_ascii_case("true");
                    let bit = match cap_name {
                        "crypto" => CAP_CRYPTO,
                        "journal" => CAP_JOURNAL,
                        "sticker_trie" | "trie" => CAP_TRIE,
                        "physics" => CAP_PHYSICS,
                        "power" => CAP_POWER,
                        "pixel" => CAP_PIXEL,
                        "layout" => CAP_LAYOUT,
                        "text" => CAP_TEXT,
                        "camera" => CAP_CAMERA,
                        "ime" => CAP_IME,
                        _ => 0,
                    };
                    if bit != 0 {
                        if enabled {
                            cfg.capabilities_mask |= bit;
                        } else {
                            cfg.capabilities_mask &= !bit;
                        }
                    }
                }
                _ => {}
            }
        }
        cfg
    }

    pub fn allows_origin(&self, origin: &str, bound_port: u16) -> bool {
        let o = origin.trim();
        if o.is_empty() {
            return false;
        }
        let local1 = format!("http://127.0.0.1:{}", bound_port);
        let local2 = format!("http://localhost:{}", bound_port);
        if o.eq_ignore_ascii_case(&local1) || o.eq_ignore_ascii_case(&local2) {
            return true;
        }
        self.allowed_origins
            .iter()
            .any(|allowed| allowed.eq_ignore_ascii_case(o))
    }

    pub fn has_capability(&self, bit: u64) -> bool {
        (self.capabilities_mask & bit) == bit
    }
}

/// Packed RGBA8 color in `#[repr(C)]` layout for zero-copy ABI transport.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct PixelColor {
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub a: u8,
}

impl PixelColor {
    pub const TRANSPARENT: Self = Self { r: 0, g: 0, b: 0, a: 0 };
    pub const BLACK: Self = Self { r: 0, g: 0, b: 0, a: 255 };
    pub const WHITE: Self = Self { r: 255, g: 255, b: 255, a: 255 };

    pub const fn rgba(r: u8, g: u8, b: u8, a: u8) -> Self {
        Self { r, g, b, a }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct PixelRect {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

impl PixelRect {
    pub const fn new(x: f32, y: f32, width: f32, height: f32) -> Self {
        Self { x, y, width, height }
    }

    pub fn union(&self, other: &Self) -> Self {
        if self.width <= 0.0 || self.height <= 0.0 {
            return *other;
        }
        if other.width <= 0.0 || other.height <= 0.0 {
            return *self;
        }
        let x0 = self.x.min(other.x);
        let y0 = self.y.min(other.y);
        let x1 = (self.x + self.width).max(other.x + other.width);
        let y1 = (self.y + self.height).max(other.y + other.height);
        Self {
            x: x0,
            y: y0,
            width: (x1 - x0).max(0.0),
            height: (y1 - y0).max(0.0),
        }
    }

    pub fn intersects(&self, other: &Self) -> bool {
        if self.width <= 0.0 || self.height <= 0.0 || other.width <= 0.0 || other.height <= 0.0 {
            return false;
        }
        self.x < other.x + other.width
            && self.x + self.width > other.x
            && self.y < other.y + other.height
            && self.y + self.height > other.y
    }
}

#[repr(u32)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RenderOpcode {
    Clear = 1,
    DrawRect = 2,
    DrawRoundedRect = 3,
    DrawGlyphRun = 4,
    PushClip = 5,
    PopClip = 6,
    PushTransform = 7,
    PopTransform = 8,
    DrawTexture = 9,
    BlurRegion = 10,
    SetVSyncTarget = 11,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PixelCommand {
    pub opcode: RenderOpcode,
    pub flags: u32,
    pub rect: PixelRect,
    pub radius_px: f32,
    pub border_px: f32,
    pub color: PixelColor,
    pub secondary_color: PixelColor,
    pub resource_id: u64,
    pub offset_or_hz: f32,
    pub payload_offset: u32,
    pub payload_len: u32,
}

impl PixelCommand {
    pub fn clear(color: PixelColor) -> Self {
        Self {
            opcode: RenderOpcode::Clear,
            flags: 0,
            rect: PixelRect::default(),
            radius_px: 0.0,
            border_px: 0.0,
            color,
            secondary_color: color,
            resource_id: 0,
            offset_or_hz: 0.0,
            payload_offset: 0,
            payload_len: 0,
        }
    }

    pub fn rounded_rect(rect: PixelRect, radius_px: f32, fill: PixelColor) -> Self {
        Self {
            opcode: RenderOpcode::DrawRoundedRect,
            flags: 0,
            rect,
            radius_px,
            border_px: 0.0,
            color: fill,
            secondary_color: fill,
            resource_id: 0,
            offset_or_hz: 0.0,
            payload_offset: 0,
            payload_len: 0,
        }
    }

    pub fn blur_region(rect: PixelRect, radius_px: f32) -> Self {
        Self {
            opcode: RenderOpcode::BlurRegion,
            flags: 0,
            rect,
            radius_px,
            border_px: 0.0,
            color: PixelColor::TRANSPARENT,
            secondary_color: PixelColor::TRANSPARENT,
            resource_id: 0,
            offset_or_hz: 0.0,
            payload_offset: 0,
            payload_len: 0,
        }
    }
}

#[repr(u32)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum InputEventKind {
    PointerDown = 1,
    PointerMove = 2,
    PointerUp = 3,
    PointerCancel = 4,
    Scroll = 5,
    TextCommit = 6,
    BackPressed = 7,
    Resize = 8,
    PowerChanged = 9,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct InputEvent {
    pub kind: InputEventKind,
    pub pointer_id: u32,
    pub timestamp_ns: u64,
    pub x: f32,
    pub y: f32,
    pub dx: f32,
    pub dy: f32,
}

/// Fast per-frame bump allocator with `O(1)` reset (no heap frees inside frame ticks).
pub struct FrameArena {
    storage: Vec<u8>,
    cursor: usize,
}

impl FrameArena {
    pub fn with_capacity(bytes: usize) -> Self {
        Self {
            storage: vec![0u8; bytes.max(256)],
            cursor: 0,
        }
    }

    pub fn reset(&mut self) {
        self.cursor = 0;
    }

    pub fn used_bytes(&self) -> usize {
        self.cursor
    }

    pub fn capacity_bytes(&self) -> usize {
        self.storage.len()
    }

    pub fn alloc_bytes(&mut self, data: &[u8], align: usize) -> Option<(u32, u32)> {
        let safe_align = align.max(1).next_power_of_two();
        let aligned = (self.cursor + (safe_align - 1)) & !(safe_align - 1);
        let end = aligned.checked_add(data.len())?;
        if end > self.storage.len() {
            let new_cap = (self.storage.len() * 2).max(end);
            self.storage.resize(new_cap, 0);
        }
        self.storage[aligned..end].copy_from_slice(data);
        self.cursor = end;
        Some((aligned as u32, data.len() as u32))
    }

    pub fn alloc_copy<T: Copy>(&mut self, items: &[T]) -> Option<(u32, u32)> {
        let byte_len = std::mem::size_of_val(items);
        let ptr = items.as_ptr() as *const u8;
        let bytes = unsafe { std::slice::from_raw_parts(ptr, byte_len) };
        self.alloc_bytes(bytes, align_of::<T>())
    }

    pub fn slice(&self, offset: u32, len: u32) -> &[u8] {
        let start = offset as usize;
        let end = start.saturating_add(len as usize).min(self.cursor);
        if start >= end {
            return &[];
        }
        &self.storage[start..end]
    }
}

#[repr(align(64))]
struct CachePaddedAtomic(AtomicUsize);

/// Lock-free single-producer / single-consumer binary ring buffer.
/// Capacity `N` must be a power of 2 >= 2 (one slot is sentinel so max occupancy is `N - 1`).
pub struct SpscRing<T: Copy, const N: usize> {
    head: CachePaddedAtomic,
    tail: CachePaddedAtomic,
    slots: [UnsafeCell<MaybeUninit<T>>; N],
}

unsafe impl<T: Copy + Send, const N: usize> Send for SpscRing<T, N> {}
unsafe impl<T: Copy + Send, const N: usize> Sync for SpscRing<T, N> {}

impl<T: Copy, const N: usize> SpscRing<T, N> {
    pub fn new() -> Self {
        assert!(N >= 2 && N.is_power_of_two(), "SpscRing N must be power of two >= 2");
        Self {
            head: CachePaddedAtomic(AtomicUsize::new(0)),
            tail: CachePaddedAtomic(AtomicUsize::new(0)),
            slots: [const { UnsafeCell::new(MaybeUninit::uninit()) }; N],
        }
    }

    #[inline]
    pub fn try_push(&self, value: T) -> Result<(), T> {
        let tail = self.tail.0.load(Ordering::Relaxed);
        let next = (tail + 1) & (N - 1);
        let head = self.head.0.load(Ordering::Acquire);
        if next == head {
            return Err(value);
        }
        unsafe {
            (*self.slots[tail].get()).write(value);
        }
        self.tail.0.store(next, Ordering::Release);
        Ok(())
    }

    #[inline]
    pub fn try_pop(&self) -> Option<T> {
        let head = self.head.0.load(Ordering::Relaxed);
        let tail = self.tail.0.load(Ordering::Acquire);
        if head == tail {
            return None;
        }
        let val = unsafe { (*self.slots[head].get()).assume_init_read() };
        self.head.0.store((head + 1) & (N - 1), Ordering::Release);
        Some(val)
    }

    pub fn len(&self) -> usize {
        let head = self.head.0.load(Ordering::Acquire);
        let tail = self.tail.0.load(Ordering::Acquire);
        tail.wrapping_sub(head) & (N - 1)
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

impl<T: Copy, const N: usize> Default for SpscRing<T, N> {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RegisteredCapability {
    pub name: String,
    pub version: u32,
    pub enabled: bool,
    pub flags: u64,
}

#[derive(Default)]
pub struct CapabilityRegistry {
    entries: BTreeMap<String, RegisteredCapability>,
}

impl CapabilityRegistry {
    pub fn from_manifest(manifest: &EngineManifestConfig) -> Self {
        let mut reg = Self::default();
        let table = [
            ("crypto", CAP_CRYPTO),
            ("journal", CAP_JOURNAL),
            ("sticker_trie", CAP_TRIE),
            ("physics", CAP_PHYSICS),
            ("power", CAP_POWER),
            ("pixel", CAP_PIXEL),
            ("layout", CAP_LAYOUT),
            ("text", CAP_TEXT),
            ("camera", CAP_CAMERA),
            ("ime", CAP_IME),
        ];
        for (name, bit) in table {
            reg.register(name, NEXIUM_ABI_VERSION, manifest.has_capability(bit), bit);
        }
        reg
    }

    pub fn register(&mut self, name: &str, version: u32, enabled: bool, flags: u64) {
        self.entries.insert(
            name.to_string(),
            RegisteredCapability {
                name: name.to_string(),
                version,
                enabled,
                flags,
            },
        );
    }

    pub fn is_enabled(&self, name: &str) -> bool {
        self.entries.get(name).map(|c| c.enabled).unwrap_or(false)
    }

    pub fn enabled_names(&self) -> Vec<String> {
        self.entries
            .values()
            .filter(|c| c.enabled)
            .map(|c| c.name.clone())
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn manifest_parses_generic_app_without_nexchat_coupling() {
        let toml = r#"
[app]
name = "Pulse Studio"
id = "io.pulsestudio.app"
version = "2.1.0"

[nexium]
renderer = "pixel"
min_fps = 30
max_fps = 120
cool_charge_mode = true

[capabilities]
crypto = true
journal = false
sticker_trie = false
pixel = true
camera = true
"#;
        let cfg = EngineManifestConfig::parse_toml_subset(toml);
        assert_eq!(cfg.app_name, "Pulse Studio");
        assert_eq!(cfg.app_id, "io.pulsestudio.app");
        assert_eq!(cfg.vault_subdir, "Pulse_Studio");
        assert_eq!(cfg.renderer, RendererMode::Pixel);
        assert!(cfg.has_capability(CAP_PIXEL | CAP_CAMERA | CAP_CRYPTO));
        assert!(!cfg.has_capability(CAP_JOURNAL));
        assert!(!cfg.has_capability(CAP_TRIE));
        assert!(!cfg.allows_origin("https://nexchat-drab.vercel.app", 18493));
        assert!(cfg.allows_origin("http://127.0.0.1:18493", 18493));
    }

    #[test]
    fn spsc_ring_and_frame_arena_zero_copy_roundtrip() {
        let ring: SpscRing<PixelCommand, 16> = SpscRing::new();
        let mut arena = FrameArena::with_capacity(512);
        let payload = arena.alloc_bytes(b"Hello Nexium", 4).unwrap();
        let mut cmd = PixelCommand::rounded_rect(PixelRect::new(10.0, 20.0, 120.0, 44.0), 12.0, PixelColor::rgba(0, 255, 136, 255));
        cmd.payload_offset = payload.0;
        cmd.payload_len = payload.1;
        ring.try_push(cmd).unwrap();
        let popped = ring.try_pop().unwrap();
        assert_eq!(arena.slice(popped.payload_offset, popped.payload_len), b"Hello Nexium");
        arena.reset();
        assert_eq!(arena.used_bytes(), 0);
    }
}
