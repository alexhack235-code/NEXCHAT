use std::collections::HashMap;

#[inline]
fn is_combining_mark(ch: char) -> bool {
    let cp = ch as u32;
    matches!(
        cp,
        0x0300..=0x036F
            | 0x0483..=0x0489
            | 0x0591..=0x05BD
            | 0x05BF
            | 0x05C1..=0x05C2
            | 0x05C4..=0x05C7
            | 0x0610..=0x061A
            | 0x064B..=0x065F
            | 0x0670
            | 0x06D6..=0x06ED
            | 0x0900..=0x0903
            | 0x093A..=0x094F
            | 0x1AB0..=0x1AFF
            | 0x1DC0..=0x1DFF
            | 0x20D0..=0x20FF
            | 0xFE00..=0xFE0F
            | 0xFE20..=0xFE2F
    )
}

#[inline]
fn is_rtl_char(ch: char) -> bool {
    let cp = ch as u32;
    matches!(
        cp,
        0x0590..=0x05FF
            | 0x0600..=0x06FF
            | 0x0700..=0x074F
            | 0x0750..=0x077F
            | 0x0780..=0x07BF
            | 0x08A0..=0x08FF
            | 0xFB50..=0xFDFF
            | 0xFE70..=0xFEFF
    )
}

#[inline]
fn is_cjk_or_emoji(ch: char) -> bool {
    let cp = ch as u32;
    matches!(
        cp,
        0x3040..=0x30FF | 0x4E00..=0x9FFF | 0xAC00..=0xD7AF | 0x1F300..=0x1FAFF
    )
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ScriptDirection {
    Ltr,
    Rtl,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GraphemeCluster {
    pub text: String,
    pub byte_start: usize,
    pub byte_end: usize,
    pub is_rtl: bool,
    pub is_emoji: bool,
}

/// Segments UTF-8 text into visual grapheme clusters, preserving Yoruba tone/underdot marks
/// (`ẹ̀`, `ọ́`, `ṣ`), Arabic diacritics, variation selectors, and ZWJ emoji chains.
pub fn segment_graphemes(input: &str) -> Vec<GraphemeCluster> {
    let mut clusters: Vec<GraphemeCluster> = Vec::new();
    let mut join_next_with_zwj = false;

    for (byte_idx, ch) in input.char_indices() {
        let ch_len = ch.len_utf8();
        if ch as u32 == 0x200D {
            if let Some(last) = clusters.last_mut() {
                last.text.push(ch);
                last.byte_end = byte_idx + ch_len;
                last.is_emoji = true;
            }
            join_next_with_zwj = true;
            continue;
        }

        if join_next_with_zwj || is_combining_mark(ch) {
            if let Some(last) = clusters.last_mut() {
                last.text.push(ch);
                last.byte_end = byte_idx + ch_len;
                join_next_with_zwj = false;
                continue;
            }
        }

        join_next_with_zwj = false;
        clusters.push(GraphemeCluster {
            text: ch.to_string(),
            byte_start: byte_idx,
            byte_end: byte_idx + ch_len,
            is_rtl: is_rtl_char(ch),
            is_emoji: (ch as u32) >= 0x1F300 && (ch as u32) <= 0x1FAFF,
        });
    }

    clusters
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BreakOpportunity {
    Mandatory,
    Soft,
}

/// Returns `(byte_offset, BreakOpportunity)` positions aligned with UAX #14 wrapping rules.
pub fn find_line_break_opportunities(input: &str) -> Vec<(usize, BreakOpportunity)> {
    let mut out = Vec::new();
    for (idx, ch) in input.char_indices() {
        let end = idx + ch.len_utf8();
        if ch == '\n' {
            out.push((end, BreakOpportunity::Mandatory));
        } else if ch.is_whitespace() || ch == '-' || is_cjk_or_emoji(ch) {
            out.push((end, BreakOpportunity::Soft));
        }
    }
    out
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BidiRun {
    pub direction: ScriptDirection,
    pub text: String,
    pub byte_start: usize,
    pub byte_end: usize,
}

/// Resolves BiDi directional runs and returns them in visual display order (reversing RTL clusters).
pub fn resolve_bidi_runs(input: &str, base_dir: ScriptDirection) -> Vec<BidiRun> {
    let clusters = segment_graphemes(input);
    if clusters.is_empty() {
        return Vec::new();
    }

    let mut runs: Vec<BidiRun> = Vec::new();
    for cl in clusters {
        let first_ch = cl.text.chars().next().unwrap_or(' ');
        let dir = if cl.is_rtl {
            ScriptDirection::Rtl
        } else if first_ch.is_alphabetic() {
            ScriptDirection::Ltr
        } else if let Some(prev) = runs.last() {
            prev.direction
        } else {
            base_dir
        };

        if let Some(last) = runs.last_mut() {
            if last.direction == dir {
                last.text.push_str(&cl.text);
                last.byte_end = cl.byte_end;
                continue;
            }
        }
        runs.push(BidiRun {
            direction: dir,
            text: cl.text,
            byte_start: cl.byte_start,
            byte_end: cl.byte_end,
        });
    }

    for run in &mut runs {
        if run.direction == ScriptDirection::Rtl {
            let mut rtl_clusters = segment_graphemes(&run.text);
            rtl_clusters.reverse();
            run.text = rtl_clusters.into_iter().map(|c| c.text).collect();
        }
    }
    runs
}

#[derive(Clone, Copy, Debug)]
pub struct FontMetrics {
    pub font_size_px: f32,
    pub line_height_px: f32,
    pub ascent_px: f32,
}

impl Default for FontMetrics {
    fn default() -> Self {
        Self {
            font_size_px: 15.0,
            line_height_px: 20.0,
            ascent_px: 14.0,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct ShapedGlyph {
    pub cluster: String,
    pub x_px: f32,
    pub y_px: f32,
    pub advance_px: f32,
    pub is_emoji: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ShapedLine {
    pub glyphs: Vec<ShapedGlyph>,
    pub width_px: f32,
    pub y_px: f32,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ShapedParagraph {
    pub lines: Vec<ShapedLine>,
    pub max_width_px: f32,
    pub total_height_px: f32,
}

fn measure_cluster_advance(cluster: &str, font_size: f32, prev_cluster: Option<&str>) -> f32 {
    let base = cluster.chars().next().unwrap_or(' ');
    let base_adv = if base == '\n' {
        0.0
    } else if base == ' ' {
        font_size * 0.30
    } else if is_cjk_or_emoji(base) {
        font_size * 1.05
    } else if matches!(base, 'i' | 'l' | '!' | '.' | ',' | ':' | ';') {
        font_size * 0.32
    } else if matches!(base, 'm' | 'w' | 'M' | 'W') {
        font_size * 0.82
    } else {
        font_size * 0.56
    };

    let kern = match (prev_cluster.and_then(|s| s.chars().next()), Some(base)) {
        (Some('A'), Some('V')) | (Some('V'), Some('A')) | (Some('T'), Some('o')) | (Some('W'), Some('a')) => {
            -font_size * 0.08
        }
        _ => 0.0,
    };
    (base_adv + kern).max(0.0)
}

/// Shapes and wraps UTF-8 text into positioned visual glyphs (`ShapedParagraph`) obeying BiDi + `max_width_px`.
pub fn shape_and_wrap_paragraph(
    text: &str,
    max_width_px: f32,
    metrics: FontMetrics,
    base_dir: ScriptDirection,
) -> ShapedParagraph {
    let wrap_w = if max_width_px > 0.0 { max_width_px } else { f32::INFINITY };
    let mut lines: Vec<ShapedLine> = Vec::new();
    let mut max_seen_w = 0.0f32;

    for raw_para in text.split('\n') {
        let runs = resolve_bidi_runs(raw_para, base_dir);
        let mut cur_glyphs: Vec<ShapedGlyph> = Vec::new();
        let mut cur_x = 0.0f32;
        let mut prev_cluster: Option<String> = None;

        for run in runs {
            for cl in segment_graphemes(&run.text) {
                let mut adv = measure_cluster_advance(&cl.text, metrics.font_size_px, prev_cluster.as_deref());
                if cur_x > 0.0 && cur_x + adv > wrap_w {
                    let line_y = (lines.len() as f32) * metrics.line_height_px;
                    max_seen_w = max_seen_w.max(cur_x);
                    lines.push(ShapedLine {
                        glyphs: std::mem::take(&mut cur_glyphs),
                        width_px: cur_x,
                        y_px: line_y,
                    });
                    cur_x = 0.0;
                    adv = measure_cluster_advance(&cl.text, metrics.font_size_px, None);
                }
                let line_y = (lines.len() as f32) * metrics.line_height_px;
                cur_glyphs.push(ShapedGlyph {
                    cluster: cl.text.clone(),
                    x_px: cur_x,
                    y_px: line_y + metrics.ascent_px,
                    advance_px: adv,
                    is_emoji: cl.is_emoji,
                });
                cur_x += adv;
                prev_cluster = Some(cl.text);
            }
        }

        let line_y = (lines.len() as f32) * metrics.line_height_px;
        max_seen_w = max_seen_w.max(cur_x);
        lines.push(ShapedLine {
            glyphs: cur_glyphs,
            width_px: cur_x,
            y_px: line_y,
        });
    }

    let total_h = (lines.len() as f32) * metrics.line_height_px;
    ShapedParagraph {
        lines,
        max_width_px: max_seen_w,
        total_height_px: total_h,
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GlyphFormat {
    R8 = 1,
    Rgba8 = 4,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct AtlasSlot {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
    pub format: GlyphFormat,
    pub last_used_tick: u64,
}

/// Shelf-packed GPU glyph texture atlas (`R8` grayscale & `RGBA8` emoji) with LRU eviction.
pub struct GlyphAtlas {
    pub width: u32,
    pub height: u32,
    shelf_x: u32,
    shelf_y: u32,
    shelf_h: u32,
    tick: u64,
    entries: HashMap<String, AtlasSlot>,
}

impl GlyphAtlas {
    pub fn new(width: u32, height: u32) -> Self {
        Self {
            width: width.max(64),
            height: height.max(64),
            shelf_x: 0,
            shelf_y: 0,
            shelf_h: 0,
            tick: 0,
            entries: HashMap::new(),
        }
    }

    pub fn insert_or_touch(&mut self, key: &str, gw: u32, gh: u32, format: GlyphFormat) -> Option<AtlasSlot> {
        self.tick = self.tick.saturating_add(1);
        if let Some(existing) = self.entries.get_mut(key) {
            existing.last_used_tick = self.tick;
            return Some(*existing);
        }

        let w = gw.max(1);
        let h = gh.max(1);
        if w > self.width || h > self.height {
            return None;
        }

        if self.shelf_x + w > self.width {
            self.shelf_y = self.shelf_y.saturating_add(self.shelf_h + 1);
            self.shelf_x = 0;
            self.shelf_h = 0;
        }

        if self.shelf_y + h > self.height {
            // Evict least-recently-used shelf space when full (clean reset when saturated)
            self.evict_oldest_half();
            if self.shelf_y + h > self.height {
                self.entries.clear();
                self.shelf_x = 0;
                self.shelf_y = 0;
                self.shelf_h = 0;
            }
        }

        let slot = AtlasSlot {
            x: self.shelf_x,
            y: self.shelf_y,
            width: w,
            height: h,
            format,
            last_used_tick: self.tick,
        };
        self.shelf_x += w + 1;
        self.shelf_h = self.shelf_h.max(h);
        self.entries.insert(key.to_string(), slot);
        Some(slot)
    }

    fn evict_oldest_half(&mut self) {
        if self.entries.is_empty() {
            return;
        }
        let mut pairs: Vec<(String, u64)> = self
            .entries
            .iter()
            .map(|(k, v)| (k.clone(), v.last_used_tick))
            .collect();
        pairs.sort_by_key(|p| p.1);
        let drop_count = (pairs.len() / 2).max(1);
        for (k, _) in pairs.into_iter().take(drop_count) {
            self.entries.remove(&k);
        }
    }

    pub fn cached_count(&self) -> usize {
        self.entries.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn grapheme_keeps_yoruba_diacritics_and_zwj_emoji_intact() {
        let s = "Ẹ̀rọ 👨‍👩‍👧";
        let g = segment_graphemes(s);
        assert_eq!(g[0].text, "Ẹ̀");
        assert_eq!(g[1].text, "r");
        assert_eq!(g[2].text, "ọ");
        assert!(g[4].is_emoji);
        assert_eq!(g.len(), 5);
    }

    #[test]
    fn bidi_and_shaper_wrap_mixed_text_and_pack_atlas() {
        let runs = resolve_bidi_runs("NEXCHAT مرحبا", ScriptDirection::Ltr);
        assert_eq!(runs.len(), 2);
        assert_eq!(runs[0].direction, ScriptDirection::Ltr);
        assert_eq!(runs[1].direction, ScriptDirection::Rtl);

        let shaped = shape_and_wrap_paragraph(
            "Hello NEXCHAT Pixel Engine",
            90.0,
            FontMetrics::default(),
            ScriptDirection::Ltr,
        );
        assert!(shaped.lines.len() >= 2);
        assert!(shaped.lines[0].width_px <= 90.0);

        let mut atlas = GlyphAtlas::new(128, 128);
        let s1 = atlas.insert_or_touch("A_15", 10, 14, GlyphFormat::R8).unwrap();
        let s2 = atlas.insert_or_touch("emoji_smile", 16, 16, GlyphFormat::Rgba8).unwrap();
        assert_ne!(s1.x, s2.x);
        assert_eq!(atlas.cached_count(), 2);
    }
}
