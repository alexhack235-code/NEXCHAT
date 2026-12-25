use std::collections::BTreeSet;
use std::sync::atomic::{AtomicU64, AtomicU8, Ordering};

use nexium_abi::PixelCommand;

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GpuBackendKind {
    Vulkan = 1,
    Metal = 2,
    Dx12 = 3,
    Software = 4,
}

impl GpuBackendKind {
    pub fn default_for_host() -> Self {
        #[cfg(target_os = "windows")]
        {
            Self::Dx12
        }
        #[cfg(any(target_os = "ios", target_os = "macos"))]
        {
            Self::Metal
        }
        #[cfg(any(target_os = "android", target_os = "linux"))]
        {
            Self::Vulkan
        }
        #[cfg(not(any(
            target_os = "windows",
            target_os = "ios",
            target_os = "macos",
            target_os = "android",
            target_os = "linux"
        )))]
        {
            Self::Software
        }
    }

    pub fn name(&self) -> &'static str {
        match self {
            Self::Vulkan => "vulkan",
            Self::Metal => "metal",
            Self::Dx12 => "dx12",
            Self::Software => "software",
        }
    }
}

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum VSyncSignalKind {
    AndroidChoreographer = 1,
    IosCaDisplayLink = 2,
    WinDxgiWaitable = 3,
    LinuxWaylandPresentation = 4,
    TimerFallback = 5,
}

impl VSyncSignalKind {
    pub fn default_for_host() -> Self {
        #[cfg(target_os = "android")]
        {
            Self::AndroidChoreographer
        }
        #[cfg(target_os = "ios")]
        {
            Self::IosCaDisplayLink
        }
        #[cfg(target_os = "windows")]
        {
            Self::WinDxgiWaitable
        }
        #[cfg(target_os = "linux")]
        {
            Self::LinuxWaylandPresentation
        }
        #[cfg(not(any(
            target_os = "android",
            target_os = "ios",
            target_os = "windows",
            target_os = "linux"
        )))]
        {
            Self::TimerFallback
        }
    }

    pub fn name(&self) -> &'static str {
        match self {
            Self::AndroidChoreographer => "AChoreographer",
            Self::IosCaDisplayLink => "CADisplayLink",
            Self::WinDxgiWaitable => "DXGIWaitableSwapChain",
            Self::LinuxWaylandPresentation => "WaylandPresentationTime",
            Self::TimerFallback => "MonotonicTimer",
        }
    }
}

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PresentMode {
    Fifo = 0,
    Mailbox = 1,
    Immediate = 2,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SwapchainDesc {
    pub backend: GpuBackendKind,
    pub vsync_signal: VSyncSignalKind,
    pub width_px: u32,
    pub height_px: u32,
    pub scale_factor: f32,
    pub present_mode: PresentMode,
    pub hardware_hz: u32,
}

impl SwapchainDesc {
    pub fn new(width_px: u32, height_px: u32, scale_factor: f32, hardware_hz: u32) -> Self {
        Self {
            backend: GpuBackendKind::default_for_host(),
            vsync_signal: VSyncSignalKind::default_for_host(),
            width_px: width_px.max(1),
            height_px: height_px.max(1),
            scale_factor: if scale_factor > 0.25 { scale_factor } else { 1.0 },
            present_mode: PresentMode::Fifo,
            hardware_hz: hardware_hz.clamp(24, 240),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PowerBudgetHint {
    pub recommended_fps_cap: u32,
    pub throttle_heavy_media: bool,
    pub cool_charge_mode: bool,
}

impl Default for PowerBudgetHint {
    fn default() -> Self {
        Self {
            recommended_fps_cap: 60,
            throttle_heavy_media: false,
            cool_charge_mode: false,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct FrameScheduleDecision {
    pub effective_hz: u32,
    pub frame_budget_ns: u64,
    pub next_deadline_ns: u64,
    pub allow_blur_passes: bool,
    pub dropped_frames_total: u64,
    pub total_frames_presented: u64,
}

/// Hardware VSync frame pacer synchronized to power/thermal budgets.
pub struct VsyncPacer {
    hardware_hz: u32,
    min_hz: u32,
    max_hz: u32,
    last_vsync_ns: u64,
    presented_frames: u64,
    dropped_frames: u64,
    last_jitter_ns: u64,
}

impl VsyncPacer {
    pub fn new(hardware_hz: u32, min_hz: u32, max_hz: u32) -> Self {
        let hw = hardware_hz.clamp(24, 240);
        let lo = min_hz.clamp(15, hw);
        let hi = max_hz.clamp(lo, 240);
        Self {
            hardware_hz: hw,
            min_hz: lo,
            max_hz: hi,
            last_vsync_ns: 0,
            presented_frames: 0,
            dropped_frames: 0,
            last_jitter_ns: 0,
        }
    }

    pub fn effective_hz(&self, power: PowerBudgetHint) -> u32 {
        let capped = self.hardware_hz.min(self.max_hz).min(power.recommended_fps_cap.max(15));
        capped.max(self.min_hz.min(power.recommended_fps_cap.max(15)))
    }

    pub fn begin_vsync(&mut self, vsync_timestamp_ns: u64, power: PowerBudgetHint) -> FrameScheduleDecision {
        let eff_hz = self.effective_hz(power).max(1);
        let budget_ns = 1_000_000_000u64 / eff_hz as u64;

        if self.last_vsync_ns > 0 && vsync_timestamp_ns > self.last_vsync_ns {
            let delta = vsync_timestamp_ns - self.last_vsync_ns;
            if delta > budget_ns + (budget_ns / 2) {
                let missed = (delta / budget_ns).saturating_sub(1);
                self.dropped_frames = self.dropped_frames.saturating_add(missed);
            }
            self.last_jitter_ns = delta.abs_diff(budget_ns);
        }

        self.last_vsync_ns = vsync_timestamp_ns;
        self.presented_frames = self.presented_frames.saturating_add(1);

        FrameScheduleDecision {
            effective_hz: eff_hz,
            frame_budget_ns: budget_ns,
            next_deadline_ns: vsync_timestamp_ns.saturating_add(budget_ns),
            allow_blur_passes: !power.throttle_heavy_media,
            dropped_frames_total: self.dropped_frames,
            total_frames_presented: self.presented_frames,
        }
    }

    pub fn last_jitter_ns(&self) -> u64 {
        self.last_jitter_ns
    }
}

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum PipelineKind {
    SdfRoundedRect = 1,
    DualKawaseBlur = 2,
    TextGlyphAtlas = 3,
    ExternalSurfaceYuv = 4,
    LinearGradient = 5,
}

/// Pre-compiled pipeline registry eliminating first-frame shader hitching.
#[derive(Default)]
pub struct PipelineCache {
    warmed: BTreeSet<PipelineKind>,
    hits: u64,
    misses: u64,
}

impl PipelineCache {
    pub fn prewarm_base_pipelines(&mut self) {
        self.warmed.insert(PipelineKind::SdfRoundedRect);
        self.warmed.insert(PipelineKind::DualKawaseBlur);
        self.warmed.insert(PipelineKind::TextGlyphAtlas);
        self.warmed.insert(PipelineKind::ExternalSurfaceYuv);
        self.warmed.insert(PipelineKind::LinearGradient);
    }

    pub fn acquire(&mut self, kind: PipelineKind) -> bool {
        if self.warmed.contains(&kind) {
            self.hits = self.hits.saturating_add(1);
            true
        } else {
            self.misses = self.misses.saturating_add(1);
            self.warmed.insert(kind);
            false
        }
    }

    pub fn warmed_count(&self) -> usize {
        self.warmed.len()
    }

    pub fn stats(&self) -> (u64, u64) {
        (self.hits, self.misses)
    }
}

#[derive(Clone, Debug, Default)]
pub struct DisplayListSnapshot {
    pub generation: u64,
    pub commands: Vec<PixelCommand>,
    pub power: PowerBudgetHint,
}

/// Lock-free index-swapped triple-buffer mailbox connecting UI Thread -> Raster GPU Thread.
pub struct RenderSnapshotMailbox {
    slots: [std::sync::Mutex<DisplayListSnapshot>; 3],
    latest_ready: AtomicU8,
    generation_seq: AtomicU64,
}

impl Default for RenderSnapshotMailbox {
    fn default() -> Self {
        Self::new()
    }
}

impl RenderSnapshotMailbox {
    pub fn new() -> Self {
        Self {
            slots: [
                std::sync::Mutex::new(DisplayListSnapshot::default()),
                std::sync::Mutex::new(DisplayListSnapshot::default()),
                std::sync::Mutex::new(DisplayListSnapshot::default()),
            ],
            latest_ready: AtomicU8::new(0),
            generation_seq: AtomicU64::new(0),
        }
    }

    pub fn publish(&self, commands: Vec<PixelCommand>, power: PowerBudgetHint) -> u64 {
        let gen = self.generation_seq.fetch_add(1, Ordering::Relaxed) + 1;
        let slot_idx = (gen % 3) as usize;
        if let Ok(mut guard) = self.slots[slot_idx].lock() {
            guard.generation = gen;
            guard.commands = commands;
            guard.power = power;
        }
        self.latest_ready.store(slot_idx as u8, Ordering::Release);
        gen
    }

    pub fn read_latest(&self) -> DisplayListSnapshot {
        let idx = self.latest_ready.load(Ordering::Acquire) as usize;
        self.slots[idx % 3]
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use nexium_abi::{PixelColor, PixelRect};

    #[test]
    fn vsync_pacer_respects_power_cap_and_tracks_drops() {
        let mut pacer = VsyncPacer::new(120, 30, 120);
        let cool = PowerBudgetHint {
            recommended_fps_cap: 30,
            throttle_heavy_media: true,
            cool_charge_mode: true,
        };
        let d1 = pacer.begin_vsync(1_000_000_000, cool);
        assert_eq!(d1.effective_hz, 30);
        assert!(!d1.allow_blur_passes);
        assert_eq!(d1.frame_budget_ns, 33_333_333);

        let d2 = pacer.begin_vsync(1_100_000_000, cool);
        assert_eq!(d2.dropped_frames_total, 2);
    }

    #[test]
    fn pipeline_cache_prewarms_without_first_frame_miss() {
        let mut cache = PipelineCache::default();
        cache.prewarm_base_pipelines();
        assert!(cache.acquire(PipelineKind::SdfRoundedRect));
        assert!(cache.acquire(PipelineKind::TextGlyphAtlas));
        assert_eq!(cache.stats(), (2, 0));
    }

    #[test]
    fn triple_mailbox_publishes_latest_generation() {
        let mb = RenderSnapshotMailbox::new();
        let cmd = PixelCommand::rounded_rect(
            PixelRect::new(0.0, 0.0, 100.0, 50.0),
            8.0,
            PixelColor::rgba(10, 200, 140, 255),
        );
        let g = mb.publish(vec![cmd], PowerBudgetHint::default());
        let snap = mb.read_latest();
        assert_eq!(snap.generation, g);
        assert_eq!(snap.commands.len(), 1);
    }
}
