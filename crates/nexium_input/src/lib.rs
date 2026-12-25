use std::collections::BTreeMap;

use nexium_abi::{InputEvent, InputEventKind, PixelRect};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GestureKind {
    Tap,
    LongPress,
    VerticalScroll,
    HorizontalDrag,
    EdgeSwipeBack,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ArenaDecision {
    Undecided,
    Winner(GestureKind),
    Rejected,
}

#[derive(Clone, Copy, Debug)]
struct TouchSample {
    x: f32,
    y: f32,
    t_ns: u64,
}

/// Sliding-window pointer tracker with least-squares fling velocity estimation
/// and Flutter-style gesture disambiguation (Tap vs LongPress vs Scroll vs EdgeSwipeBack).
pub struct GestureArena {
    touch_slop_px: f32,
    edge_swipe_margin_px: f32,
    long_press_ns: u64,
    active_pointer: Option<u32>,
    start_x: f32,
    start_y: f32,
    start_ns: u64,
    samples: Vec<TouchSample>,
    pub decision: ArenaDecision,
}

impl Default for GestureArena {
    fn default() -> Self {
        Self::new(8.0, 28.0, 500_000_000)
    }
}

impl GestureArena {
    pub fn new(touch_slop_px: f32, edge_swipe_margin_px: f32, long_press_ns: u64) -> Self {
        Self {
            touch_slop_px: touch_slop_px.max(2.0),
            edge_swipe_margin_px: edge_swipe_margin_px.max(8.0),
            long_press_ns: long_press_ns.max(150_000_000),
            active_pointer: None,
            start_x: 0.0,
            start_y: 0.0,
            start_ns: 0,
            samples: Vec::with_capacity(16),
            decision: ArenaDecision::Undecided,
        }
    }

    pub fn push_event(&mut self, ev: InputEvent, viewport_width_px: f32) -> ArenaDecision {
        match ev.kind {
            InputEventKind::PointerDown => {
                self.active_pointer = Some(ev.pointer_id);
                self.start_x = ev.x;
                self.start_y = ev.y;
                self.start_ns = ev.timestamp_ns;
                self.samples.clear();
                self.samples.push(TouchSample {
                    x: ev.x,
                    y: ev.y,
                    t_ns: ev.timestamp_ns,
                });
                self.decision = ArenaDecision::Undecided;
            }
            InputEventKind::PointerMove => {
                if self.active_pointer != Some(ev.pointer_id) {
                    return self.decision;
                }
                if self.samples.len() >= 16 {
                    self.samples.remove(0);
                }
                self.samples.push(TouchSample {
                    x: ev.x,
                    y: ev.y,
                    t_ns: ev.timestamp_ns,
                });
                if self.decision == ArenaDecision::Undecided {
                    let dx = ev.x - self.start_x;
                    let dy = ev.y - self.start_y;
                    let dist = (dx * dx + dy * dy).sqrt();
                    if dist >= self.touch_slop_px {
                        let started_at_left_edge = self.start_x <= self.edge_swipe_margin_px;
                        let started_at_right_edge = viewport_width_px > 0.0
                            && self.start_x >= (viewport_width_px - self.edge_swipe_margin_px);
                        if dx.abs() > dy.abs() * 1.15 {
                            if (started_at_left_edge && dx > 0.0) || (started_at_right_edge && dx < 0.0) {
                                self.decision = ArenaDecision::Winner(GestureKind::EdgeSwipeBack);
                            } else {
                                self.decision = ArenaDecision::Winner(GestureKind::HorizontalDrag);
                            }
                        } else {
                            self.decision = ArenaDecision::Winner(GestureKind::VerticalScroll);
                        }
                    } else if ev.timestamp_ns.saturating_sub(self.start_ns) >= self.long_press_ns {
                        self.decision = ArenaDecision::Winner(GestureKind::LongPress);
                    }
                }
            }
            InputEventKind::PointerUp => {
                if self.active_pointer == Some(ev.pointer_id) {
                    if self.decision == ArenaDecision::Undecided {
                        let held_ns = ev.timestamp_ns.saturating_sub(self.start_ns);
                        self.decision = if held_ns >= self.long_press_ns {
                            ArenaDecision::Winner(GestureKind::LongPress)
                        } else {
                            ArenaDecision::Winner(GestureKind::Tap)
                        };
                    }
                    self.active_pointer = None;
                }
            }
            InputEventKind::PointerCancel => {
                if self.active_pointer == Some(ev.pointer_id) {
                    self.active_pointer = None;
                    self.decision = ArenaDecision::Rejected;
                }
            }
            _ => {}
        }
        self.decision
    }

    /// Least-squares velocity estimate `(vx_px_per_sec, vy_px_per_sec)` over recent samples.
    pub fn estimate_velocity_px_per_sec(&self) -> (f32, f32) {
        if self.samples.len() < 2 {
            return (0.0, 0.0);
        }
        let n = self.samples.len() as f64;
        let t0 = self.samples[0].t_ns as f64;
        let mut sum_t = 0.0;
        let mut sum_x = 0.0;
        let mut sum_y = 0.0;
        for s in &self.samples {
            let dt = (s.t_ns as f64 - t0) / 1_000_000_000.0;
            sum_t += dt;
            sum_x += s.x as f64;
            sum_y += s.y as f64;
        }
        let mean_t = sum_t / n;
        let mean_x = sum_x / n;
        let mean_y = sum_y / n;

        let mut num_x = 0.0;
        let mut num_y = 0.0;
        let mut den = 0.0;
        for s in &self.samples {
            let dt = (s.t_ns as f64 - t0) / 1_000_000_000.0 - mean_t;
            den += dt * dt;
            num_x += dt * (s.x as f64 - mean_x);
            num_y += dt * (s.y as f64 - mean_y);
        }
        if den <= 1e-9 {
            return (0.0, 0.0);
        }
        ((num_x / den) as f32, (num_y / den) as f32)
    }
}

/// Platform-agnostic IME editing buffer supporting Android `InputConnection`, iOS `UITextInput`, and Windows `TSF`.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ImeTextBuffer {
    pub text: String,
    pub selection_start: usize,
    pub selection_end: usize,
    pub composing_start: Option<usize>,
    pub composing_end: Option<usize>,
}

impl ImeTextBuffer {
    pub fn set_composing_text(&mut self, composed: &str) {
        let start = self.composing_start.unwrap_or(self.selection_start).min(self.text.len());
        let end = self.composing_end.unwrap_or(self.selection_end).min(self.text.len()).max(start);
        self.text.replace_range(start..end, composed);
        let new_end = start + composed.len();
        if composed.is_empty() {
            self.composing_start = None;
            self.composing_end = None;
        } else {
            self.composing_start = Some(start);
            self.composing_end = Some(new_end);
        }
        self.selection_start = new_end;
        self.selection_end = new_end;
    }

    pub fn commit_text(&mut self, committed: &str) {
        let (start, end) = match (self.composing_start, self.composing_end) {
            (Some(cs), Some(ce)) => (cs.min(self.text.len()), ce.min(self.text.len()).max(cs.min(self.text.len()))),
            _ => (self.selection_start.min(self.text.len()), self.selection_end.min(self.text.len()).max(self.selection_start.min(self.text.len()))),
        };
        self.text.replace_range(start..end, committed);
        let cursor = start + committed.len();
        self.composing_start = None;
        self.composing_end = None;
        self.selection_start = cursor;
        self.selection_end = cursor;
    }

    pub fn backspace(&mut self) {
        if self.selection_start != self.selection_end {
            let lo = self.selection_start.min(self.selection_end).min(self.text.len());
            let hi = self.selection_start.max(self.selection_end).min(self.text.len());
            self.text.replace_range(lo..hi, "");
            self.selection_start = lo;
            self.selection_end = lo;
            self.composing_start = None;
            self.composing_end = None;
            return;
        }
        let cursor = self.selection_start.min(self.text.len());
        if cursor == 0 {
            return;
        }
        if let Some((prev_idx, _)) = self.text[..cursor].char_indices().next_back() {
            self.text.replace_range(prev_idx..cursor, "");
            self.selection_start = prev_idx;
            self.selection_end = prev_idx;
            self.composing_start = None;
            self.composing_end = None;
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SemanticsRole {
    Container,
    Button,
    TextField,
    Heading,
    Text,
    Image,
    ListItem,
}

#[derive(Clone, Debug, PartialEq)]
pub struct SemanticsNode {
    pub id: u64,
    pub role: SemanticsRole,
    pub label: String,
    pub value: String,
    pub bounds: PixelRect,
    pub focusable: bool,
    pub enabled: bool,
    pub children: Vec<u64>,
}

/// Off-thread accessibility tree backing Android TalkBack, iOS VoiceOver, Windows UIA, and Linux AT-SPI.
#[derive(Default)]
pub struct SemanticsTree {
    nodes: BTreeMap<u64, SemanticsNode>,
    announcements: Vec<String>,
}

impl SemanticsTree {
    pub fn upsert(&mut self, node: SemanticsNode) {
        self.nodes.insert(node.id, node);
    }

    pub fn get(&self, id: u64) -> Option<&SemanticsNode> {
        self.nodes.get(&id)
    }

    pub fn hit_test_accessible(&self, x: f32, y: f32) -> Option<&SemanticsNode> {
        self.nodes
            .values()
            .rev()
            .find(|n| {
                n.focusable
                    && n.enabled
                    && x >= n.bounds.x
                    && x <= n.bounds.x + n.bounds.width
                    && y >= n.bounds.y
                    && y <= n.bounds.y + n.bounds.height
            })
    }

    pub fn announce(&mut self, message: &str) {
        if !message.trim().is_empty() {
            self.announcements.push(message.to_string());
        }
    }

    pub fn drain_announcements(&mut self) -> Vec<String> {
        std::mem::take(&mut self.announcements)
    }

    pub fn node_count(&self) -> usize {
        self.nodes.len()
    }
}

/// Native navigation stack synchronizing hardware Back / predictive swipe-back across Android, iOS, and Desktop.
#[derive(Default)]
pub struct BackNavigationStack {
    routes: Vec<String>,
}

impl BackNavigationStack {
    pub fn with_root(root_route: &str) -> Self {
        Self {
            routes: vec![root_route.to_string()],
        }
    }

    pub fn push(&mut self, route: &str) {
        if self.routes.last().map(|r| r.as_str()) != Some(route) {
            self.routes.push(route.to_string());
        }
    }

    /// Pops top route when depth > 1; returns `true` if handled internally (do NOT exit app).
    pub fn handle_back_pressed(&mut self) -> bool {
        if self.routes.len() > 1 {
            self.routes.pop();
            true
        } else {
            false
        }
    }

    pub fn current(&self) -> Option<&str> {
        self.routes.last().map(|s| s.as_str())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gesture_arena_distinguishes_edge_swipe_back_scroll_and_tap() {
        let mut arena = GestureArena::default();
        arena.push_event(
            InputEvent {
                kind: InputEventKind::PointerDown,
                pointer_id: 1,
                timestamp_ns: 1_000_000,
                x: 10.0,
                y: 200.0,
                dx: 0.0,
                dy: 0.0,
            },
            390.0,
        );
        let d = arena.push_event(
            InputEvent {
                kind: InputEventKind::PointerMove,
                pointer_id: 1,
                timestamp_ns: 17_000_000,
                x: 42.0,
                y: 204.0,
                dx: 32.0,
                dy: 4.0,
            },
            390.0,
        );
        assert_eq!(d, ArenaDecision::Winner(GestureKind::EdgeSwipeBack));
        let (vx, _vy) = arena.estimate_velocity_px_per_sec();
        assert!(vx > 1500.0);

        arena.push_event(
            InputEvent {
                kind: InputEventKind::PointerDown,
                pointer_id: 2,
                timestamp_ns: 50_000_000,
                x: 180.0,
                y: 300.0,
                dx: 0.0,
                dy: 0.0,
            },
            390.0,
        );
        let tap = arena.push_event(
            InputEvent {
                kind: InputEventKind::PointerUp,
                pointer_id: 2,
                timestamp_ns: 90_000_000,
                x: 181.0,
                y: 301.0,
                dx: 0.0,
                dy: 0.0,
            },
            390.0,
        );
        assert_eq!(tap, ArenaDecision::Winner(GestureKind::Tap));
    }

    #[test]
    fn ime_buffer_semantics_and_back_stack_work_cleanly() {
        let mut ime = ImeTextBuffer::default();
        ime.set_composing_text("hel");
        assert_eq!(ime.text, "hel");
        ime.commit_text("hello 🌍");
        assert_eq!(ime.text, "hello 🌍");
        ime.backspace();
        assert_eq!(ime.text, "hello ");

        let mut tree = SemanticsTree::default();
        tree.upsert(SemanticsNode {
            id: 10,
            role: SemanticsRole::Button,
            label: "Send Message".to_string(),
            value: String::new(),
            bounds: PixelRect::new(300.0, 720.0, 48.0, 48.0),
            focusable: true,
            enabled: true,
            children: Vec::new(),
        });
        assert_eq!(tree.hit_test_accessible(320.0, 740.0).unwrap().id, 10);

        let mut nav = BackNavigationStack::with_root("chats");
        nav.push("chat:alex");
        assert!(nav.handle_back_pressed());
        assert_eq!(nav.current(), Some("chats"));
        assert!(!nav.handle_back_pressed());
    }
}
