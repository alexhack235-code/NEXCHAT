use nexium_abi::PixelRect;

pub const DIRTY_LAYOUT: u8 = 1 << 0;
pub const DIRTY_PAINT: u8 = 1 << 1;
pub const DIRTY_TRANSFORM: u8 = 1 << 2;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct NodeId {
    pub index: u32,
    pub generation: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FlexDirection {
    Row,
    Column,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum JustifyContent {
    Start,
    Center,
    End,
    SpaceBetween,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AlignItems {
    Start,
    Center,
    End,
    Stretch,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct EdgeInsets {
    pub top: f32,
    pub right: f32,
    pub bottom: f32,
    pub left: f32,
}

impl EdgeInsets {
    pub const fn all(v: f32) -> Self {
        Self {
            top: v,
            right: v,
            bottom: v,
            left: v,
        }
    }

    pub const fn symmetric(vertical: f32, horizontal: f32) -> Self {
        Self {
            top: vertical,
            right: horizontal,
            bottom: vertical,
            left: horizontal,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct LayoutStyle {
    pub direction: FlexDirection,
    pub justify: JustifyContent,
    pub align: AlignItems,
    pub width: Option<f32>,
    pub height: Option<f32>,
    pub min_width: f32,
    pub max_width: f32,
    pub min_height: f32,
    pub max_height: f32,
    pub flex_grow: f32,
    pub flex_shrink: f32,
    pub gap: f32,
    pub padding: EdgeInsets,
}

impl Default for LayoutStyle {
    fn default() -> Self {
        Self {
            direction: FlexDirection::Column,
            justify: JustifyContent::Start,
            align: AlignItems::Stretch,
            width: None,
            height: None,
            min_width: 0.0,
            max_width: f32::INFINITY,
            min_height: 0.0,
            max_height: f32::INFINITY,
            flex_grow: 0.0,
            flex_shrink: 1.0,
            gap: 0.0,
            padding: EdgeInsets::default(),
        }
    }
}

#[derive(Clone, Debug)]
struct LayoutSlot {
    generation: u32,
    alive: bool,
    style: LayoutStyle,
    parent: Option<u32>,
    children: Vec<u32>,
    dirty: u8,
    computed: PixelRect,
    translate_x: f32,
    translate_y: f32,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct LayoutPassStats {
    pub nodes_solved: usize,
    pub transform_only_skipped: usize,
}

/// Retained incremental layout tree with `DIRTY_LAYOUT` vs `DIRTY_TRANSFORM` fast path.
#[derive(Default)]
pub struct LayoutArena {
    slots: Vec<LayoutSlot>,
    free: Vec<u32>,
}

impl LayoutArena {
    pub fn insert_node(&mut self, style: LayoutStyle) -> NodeId {
        if let Some(idx) = self.free.pop() {
            let slot = &mut self.slots[idx as usize];
            slot.alive = true;
            slot.generation = slot.generation.wrapping_add(1);
            slot.style = style;
            slot.parent = None;
            slot.children.clear();
            slot.dirty = DIRTY_LAYOUT | DIRTY_PAINT;
            slot.computed = PixelRect::default();
            slot.translate_x = 0.0;
            slot.translate_y = 0.0;
            NodeId {
                index: idx,
                generation: slot.generation,
            }
        } else {
            let index = self.slots.len() as u32;
            self.slots.push(LayoutSlot {
                generation: 1,
                alive: true,
                style,
                parent: None,
                children: Vec::new(),
                dirty: DIRTY_LAYOUT | DIRTY_PAINT,
                computed: PixelRect::default(),
                translate_x: 0.0,
                translate_y: 0.0,
            });
            NodeId {
                index,
                generation: 1,
            }
        }
    }

    fn is_valid(&self, id: NodeId) -> bool {
        self.slots
            .get(id.index as usize)
            .map(|s| s.alive && s.generation == id.generation)
            .unwrap_or(false)
    }

    fn mark_layout_dirty_up(&mut self, idx: u32) {
        let mut cur = Some(idx);
        while let Some(i) = cur {
            if let Some(s) = self.slots.get_mut(i as usize) {
                s.dirty |= DIRTY_LAYOUT | DIRTY_PAINT;
                cur = s.parent;
            } else {
                break;
            }
        }
    }

    pub fn append_child(&mut self, parent: NodeId, child: NodeId) -> bool {
        if !self.is_valid(parent) || !self.is_valid(child) || parent.index == child.index {
            return false;
        }
        if let Some(old_parent) = self.slots[child.index as usize].parent {
            self.slots[old_parent as usize]
                .children
                .retain(|&c| c != child.index);
        }
        self.slots[child.index as usize].parent = Some(parent.index);
        self.slots[parent.index as usize].children.push(child.index);
        self.mark_layout_dirty_up(parent.index);
        true
    }

    pub fn set_style(&mut self, id: NodeId, style: LayoutStyle) -> bool {
        if !self.is_valid(id) {
            return false;
        }
        self.slots[id.index as usize].style = style;
        self.mark_layout_dirty_up(id.index);
        true
    }

    /// `O(1)` transform fast-path: skips Flexbox/constraint solving during scroll/rubber-band drags.
    pub fn update_transform_only(&mut self, id: NodeId, translate_x: f32, translate_y: f32) -> bool {
        if !self.is_valid(id) {
            return false;
        }
        let slot = &mut self.slots[id.index as usize];
        slot.translate_x = translate_x;
        slot.translate_y = translate_y;
        slot.dirty |= DIRTY_TRANSFORM | DIRTY_PAINT;
        true
    }

    pub fn computed_rect(&self, id: NodeId) -> Option<PixelRect> {
        if !self.is_valid(id) {
            return None;
        }
        let s = &self.slots[id.index as usize];
        Some(PixelRect::new(
            s.computed.x + s.translate_x,
            s.computed.y + s.translate_y,
            s.computed.width,
            s.computed.height,
        ))
    }

    pub fn compute_layout(&mut self, root: NodeId, viewport_w: f32, viewport_h: f32) -> LayoutPassStats {
        let mut stats = LayoutPassStats::default();
        if !self.is_valid(root) {
            return stats;
        }
        self.solve_subtree(root.index, 0.0, 0.0, viewport_w.max(0.0), viewport_h.max(0.0), &mut stats);
        stats
    }

    fn solve_subtree(
        &mut self,
        idx: u32,
        x: f32,
        y: f32,
        avail_w: f32,
        avail_h: f32,
        stats: &mut LayoutPassStats,
    ) {
        let needs_layout = (self.slots[idx as usize].dirty & DIRTY_LAYOUT) != 0
            || (self.slots[idx as usize].computed.x - x).abs() > 0.001
            || (self.slots[idx as usize].computed.y - y).abs() > 0.001
            || (self.slots[idx as usize].computed.width - avail_w).abs() > 0.001
            || (self.slots[idx as usize].computed.height - avail_h).abs() > 0.001;

        if !needs_layout {
            if (self.slots[idx as usize].dirty & DIRTY_TRANSFORM) != 0 {
                stats.transform_only_skipped += 1;
            }
            self.slots[idx as usize].dirty &= !(DIRTY_LAYOUT | DIRTY_TRANSFORM);
            return;
        }

        stats.nodes_solved += 1;
        let style = self.slots[idx as usize].style.clone();
        let node_w = style
            .width
            .unwrap_or(avail_w)
            .clamp(style.min_width, style.max_width.max(style.min_width));
        let node_h = style
            .height
            .unwrap_or(avail_h)
            .clamp(style.min_height, style.max_height.max(style.min_height));

        self.slots[idx as usize].computed = PixelRect::new(x, y, node_w, node_h);
        self.slots[idx as usize].dirty &= !(DIRTY_LAYOUT | DIRTY_TRANSFORM);

        let children = self.slots[idx as usize].children.clone();
        if children.is_empty() {
            return;
        }

        let inner_x = x + style.padding.left;
        let inner_y = y + style.padding.top;
        let inner_w = (node_w - style.padding.left - style.padding.right).max(0.0);
        let inner_h = (node_h - style.padding.top - style.padding.bottom).max(0.0);

        let is_row = style.direction == FlexDirection::Row;
        let main_avail = if is_row { inner_w } else { inner_h };
        let cross_avail = if is_row { inner_h } else { inner_w };
        let total_gap = style.gap.max(0.0) * (children.len().saturating_sub(1) as f32);

        let mut base_sum = 0.0f32;
        let mut grow_sum = 0.0f32;
        let mut child_bases = Vec::with_capacity(children.len());
        let mut child_crosses = Vec::with_capacity(children.len());

        for &cid in &children {
            let cs = &self.slots[cid as usize].style;
            let base_main = if is_row {
                cs.width.unwrap_or(if cs.flex_grow > 0.0 { 0.0 } else { inner_w })
            } else {
                cs.height.unwrap_or(if cs.flex_grow > 0.0 { 0.0 } else { inner_h })
            };
            let base_cross = if is_row {
                cs.height.unwrap_or(match style.align {
                    AlignItems::Stretch => cross_avail,
                    _ => cross_avail,
                })
            } else {
                cs.width.unwrap_or(cross_avail)
            };
            base_sum += base_main;
            grow_sum += cs.flex_grow.max(0.0);
            child_bases.push((cid, base_main, cs.flex_grow.max(0.0)));
            child_crosses.push(base_cross);
        }

        let free_space = (main_avail - base_sum - total_gap).max(0.0);
        let mut main_sizes = Vec::with_capacity(children.len());
        let mut used_main = total_gap;
        for (_, base_main, grow) in &child_bases {
            let extra = if grow_sum > 0.0 && *grow > 0.0 {
                free_space * (*grow / grow_sum)
            } else {
                0.0
            };
            let sz = (base_main + extra).max(0.0);
            used_main += sz;
            main_sizes.push(sz);
        }

        let extra_justify = (main_avail - used_main).max(0.0);
        let (mut cursor, dynamic_gap) = match style.justify {
            JustifyContent::Start => (0.0, style.gap.max(0.0)),
            JustifyContent::Center => (extra_justify * 0.5, style.gap.max(0.0)),
            JustifyContent::End => (extra_justify, style.gap.max(0.0)),
            JustifyContent::SpaceBetween => {
                if children.len() > 1 {
                    (0.0, style.gap.max(0.0) + extra_justify / ((children.len() - 1) as f32))
                } else {
                    (0.0, 0.0)
                }
            }
        };

        for i in 0..children.len() {
            let cid = children[i];
            let m_sz = main_sizes[i];
            let c_sz = child_crosses[i].min(cross_avail).max(0.0);
            let c_offset = match style.align {
                AlignItems::Start | AlignItems::Stretch => 0.0,
                AlignItems::Center => ((cross_avail - c_sz) * 0.5).max(0.0),
                AlignItems::End => (cross_avail - c_sz).max(0.0),
            };
            let (cx, cy, cw, ch) = if is_row {
                (inner_x + cursor, inner_y + c_offset, m_sz, c_sz)
            } else {
                (inner_x + c_offset, inner_y + cursor, c_sz, m_sz)
            };
            self.solve_subtree(cid, cx, cy, cw, ch, stats);
            cursor += m_sz + dynamic_gap;
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct VirtualViewportSlice {
    pub start_index: usize,
    pub end_index: usize,
    pub total_content_height: f32,
    pub visible_items: Vec<(usize, f32, f32)>,
}

/// Computes native virtualized scroll window bounds and per-item Y offsets with overscan.
pub fn compute_virtual_slots(
    item_heights: &[f32],
    scroll_y: f32,
    viewport_height: f32,
    overscan_px: f32,
) -> VirtualViewportSlice {
    if item_heights.is_empty() {
        return VirtualViewportSlice {
            start_index: 0,
            end_index: 0,
            total_content_height: 0.0,
            visible_items: Vec::new(),
        };
    }

    let min_y = (scroll_y - overscan_px.max(0.0)).max(0.0);
    let max_y = (scroll_y.max(0.0) + viewport_height.max(0.0) + overscan_px.max(0.0)).max(min_y);

    let mut y = 0.0f32;
    let mut start_idx = item_heights.len();
    let mut end_idx = 0usize;
    let mut visible = Vec::new();

    for (idx, &raw_h) in item_heights.iter().enumerate() {
        let h = raw_h.max(1.0);
        let top = y;
        let bottom = y + h;
        if bottom > min_y && top < max_y {
            if idx < start_idx {
                start_idx = idx;
            }
            end_idx = idx + 1;
            visible.push((idx, top, h));
        }
        y = bottom;
    }

    if start_idx == item_heights.len() {
        start_idx = 0;
    }

    VirtualViewportSlice {
        start_index: start_idx,
        end_index: end_idx,
        total_content_height: y,
        visible_items: visible,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flex_row_solves_and_transform_fast_path_skips_relayout() {
        let mut arena = LayoutArena::default();
        let root = arena.insert_node(LayoutStyle {
            direction: FlexDirection::Row,
            gap: 8.0,
            padding: EdgeInsets::all(10.0),
            ..Default::default()
        });
        let left = arena.insert_node(LayoutStyle {
            width: Some(40.0),
            height: Some(40.0),
            ..Default::default()
        });
        let mid = arena.insert_node(LayoutStyle {
            flex_grow: 1.0,
            height: Some(40.0),
            ..Default::default()
        });
        arena.append_child(root, left);
        arena.append_child(root, mid);

        let pass1 = arena.compute_layout(root, 320.0, 100.0);
        assert_eq!(pass1.nodes_solved, 3);
        let mid_rect = arena.computed_rect(mid).unwrap();
        // inner_w = 320 - 20 = 300; minus 40 left - 8 gap = 252
        assert!((mid_rect.width - 252.0).abs() < 0.01);
        assert!((mid_rect.x - 58.0).abs() < 0.01);

        arena.update_transform_only(root, 0.0, 18.5);
        let pass2 = arena.compute_layout(root, 320.0, 100.0);
        assert_eq!(pass2.nodes_solved, 0);
        assert_eq!(pass2.transform_only_skipped, 1);
        assert!((arena.computed_rect(root).unwrap().y - 18.5).abs() < 0.01);
    }

    #[test]
    fn virtual_slots_slices_large_chat_efficiently() {
        let heights = vec![64.0f32; 5000];
        let slice = compute_virtual_slots(&heights, 6400.0, 640.0, 128.0);
        assert_eq!(slice.start_index, 98);
        assert_eq!(slice.end_index, 112);
        assert_eq!(slice.total_content_height, 320_000.0);
    }
}
