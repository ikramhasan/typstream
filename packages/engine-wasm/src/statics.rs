//! Fonts for a free layout's DOCX (fixed.rs), as Word can use them: static, with TrueType outlines, and with one descent.
//!
//! Word can't pick a weight or an optical size from a variable font, draws no embedded CFF, and puts an exact line's
//! baseline a descent above its bottom, whatever the font's designer took a descent to be. So each instance the pages
//! use becomes a font of its own: its outlines as Typst drew them (`gvar` applied, cubics as quadratics), its advances,
//! an ascent of 1 em and a descent of 0.25 em. It has a name of its own too: Word prefers an installed font to an
//! embedded one of the same name, and that one has other metrics.

use ttf_parser::{Face, GlyphId, OutlineBuilder, Tag};

/// The descent of every font written here, in em.
pub const DESCENT: f64 = 0.25;

pub struct Style<'a> {
    pub family: &'a str,
    pub bold: bool,
    pub italic: bool,
}

#[derive(Default)]
struct Outline {
    /// `(x, y, on the curve)`, and where each contour ends.
    points: Vec<(i16, i16, bool)>,
    ends: Vec<u16>,
    last: (f32, f32),
}

impl Outline {
    fn point(&mut self, x: f32, y: f32, on: bool) {
        self.points.push((x.round() as i16, y.round() as i16, on));
        if on {
            self.last = (x, y);
        }
    }
}

impl OutlineBuilder for Outline {
    fn move_to(&mut self, x: f32, y: f32) {
        self.point(x, y, true);
    }
    fn line_to(&mut self, x: f32, y: f32) {
        self.point(x, y, true);
    }
    fn quad_to(&mut self, x1: f32, y1: f32, x: f32, y: f32) {
        self.point(x1, y1, false);
        self.point(x, y, true);
    }
    fn curve_to(&mut self, x1: f32, y1: f32, x2: f32, y2: f32, x: f32, y: f32) {
        // In four pieces, each a quadratic: under a unit off for a letter's curves.
        let p = [self.last, (x1, y1), (x2, y2), (x, y)];
        let at = |t: f32| {
            let u = 1.0 - t;
            let f = |a: f32, b: f32, c: f32, d: f32| {
                u * u * u * a + 3.0 * u * u * t * b + 3.0 * u * t * t * c + t * t * t * d
            };
            (f(p[0].0, p[1].0, p[2].0, p[3].0), f(p[0].1, p[1].1, p[2].1, p[3].1))
        };
        let slope = |t: f32| {
            let u = 1.0 - t;
            let f = |a: f32, b: f32, c: f32, d: f32| {
                3.0 * u * u * (b - a) + 6.0 * u * t * (c - b) + 3.0 * t * t * (d - c)
            };
            (f(p[0].0, p[1].0, p[2].0, p[3].0), f(p[0].1, p[1].1, p[2].1, p[3].1))
        };
        for i in 0..4 {
            let (t0, t1) = (i as f32 / 4.0, (i + 1) as f32 / 4.0);
            let (a, b, da, db) = (at(t0), at(t1), slope(t0), slope(t1));
            // The mean of the controls each end's tangent asks for.
            let h = (t1 - t0) / 2.0;
            let c = ((a.0 + da.0 * h + b.0 - db.0 * h) / 2.0, (a.1 + da.1 * h + b.1 - db.1 * h) / 2.0);
            self.quad_to(c.0, c.1, b.0, b.1);
        }
    }
    fn close(&mut self) {
        let start = self.ends.last().map_or(0, |&e| e as usize + 1);
        // The last point is the first again.
        if self.points.len() > start + 1 && self.points[start] == *self.points.last().unwrap() {
            self.points.pop();
        }
        if self.points.len() > start {
            self.ends.push((self.points.len() - 1) as u16);
        }
    }
}

/// A simple glyph (`glyf`), and its box.
fn glyph(outline: &Outline) -> (Vec<u8>, [i16; 4]) {
    let mut out = Vec::new();
    if outline.ends.is_empty() {
        return (out, [0; 4]);
    }
    let xs = || outline.points.iter().map(|p| p.0);
    let ys = || outline.points.iter().map(|p| p.1);
    let bbox = [xs().min().unwrap(), ys().min().unwrap(), xs().max().unwrap(), ys().max().unwrap()];
    out.extend((outline.ends.len() as i16).to_be_bytes());
    for v in bbox {
        out.extend(v.to_be_bytes());
    }
    for e in &outline.ends {
        out.extend(e.to_be_bytes());
    }
    out.extend([0, 0]);
    out.extend(outline.points.iter().map(|p| p.2 as u8));
    let mut before = 0i16;
    for x in xs() {
        out.extend(x.wrapping_sub(before).to_be_bytes());
        before = x;
    }
    before = 0;
    for y in ys() {
        out.extend(y.wrapping_sub(before).to_be_bytes());
        before = y;
    }
    while out.len() % 4 != 0 {
        out.push(0);
    }
    (out, bbox)
}

fn put(table: &mut [u8], at: usize, value: i32) {
    if let Some(b) = table.get_mut(at..at + 2) {
        b.copy_from_slice(&(value as i16).to_be_bytes());
    }
}

/// `face`, at the variations set on it, as a font Word can use.
pub fn font(face: &Face, style: &Style) -> Option<Vec<u8>> {
    let raw = face.raw_face();
    let table = |tag: &[u8; 4]| raw.table(Tag::from_bytes(tag)).map(<[u8]>::to_vec);
    let mut tables: Vec<([u8; 4], Vec<u8>)> = Vec::new();
    let (mut head, mut hhea) = (table(b"head")?, table(b"hhea")?);
    let mut os2 = table(b"OS/2")?;
    let em = face.units_per_em() as f64;
    let whole = table(b"fvar").is_none() && table(b"glyf").is_some();

    for tag in [b"cmap", b"GDEF", b"GPOS", b"GSUB", b"kern", b"BASE", b"MATH"] {
        if let Some(mut t) = table(tag) {
            // Its substitutions by weight or size (`FeatureVariations`) are over: a shaper would take them for the
            // default instance's and draw other letters.
            if !whole && matches!(tag, b"GSUB" | b"GPOS") && t.get(..4) == Some(&[0, 1, 0, 1]) {
                if let Some(at) = t.get_mut(10..14) {
                    at.fill(0);
                }
            }
            tables.push((*tag, t));
        }
    }
    if whole {
        for tag in [b"glyf", b"loca", b"hmtx", b"maxp", b"cvt ", b"fpgm", b"prep", b"gasp"] {
            if let Some(t) = table(tag) {
                tables.push((*tag, t));
            }
        }
    } else {
        let count = face.number_of_glyphs();
        let (mut glyf, mut loca, mut hmtx) = (Vec::new(), Vec::new(), Vec::new());
        let (mut points, mut contours, mut widest) = (0, 0, 0);
        for g in 0..count {
            let mut outline = Outline::default();
            face.outline_glyph(GlyphId(g), &mut outline);
            let (data, bbox) = glyph(&outline);
            points = points.max(outline.points.len());
            contours = contours.max(outline.ends.len());
            loca.extend((glyf.len() as u32).to_be_bytes());
            glyf.extend(data);
            let advance = face.glyph_hor_advance(GlyphId(g)).unwrap_or(0);
            widest = widest.max(advance);
            hmtx.extend(advance.to_be_bytes());
            hmtx.extend(bbox[0].to_be_bytes());
        }
        loca.extend((glyf.len() as u32).to_be_bytes());
        put(&mut head, 50, 1);
        put(&mut hhea, 10, widest as i32);
        put(&mut hhea, 34, count as i32);
        let mut maxp = vec![0, 1, 0, 0];
        // Points and contours; no composites, no instructions.
        for v in [count as usize, points, contours, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0] {
            maxp.extend((v as u16).to_be_bytes());
        }
        tables.extend([(*b"glyf", glyf), (*b"loca", loca), (*b"hmtx", hmtx), (*b"maxp", maxp)]);
    }

    // One ascent and descent, wherever an app looks for them.
    let (up, down) = (em.round() as i32, (em * DESCENT).round() as i32);
    for (at, v) in [(4, up), (6, -down), (8, 0)] {
        put(&mut hhea, at, v);
    }
    for (at, v) in [(68, up), (70, -down), (72, 0), (74, up), (76, down)] {
        put(&mut os2, at, v);
    }
    // Its weight and style as the family's member it is named. Who may embed it (`fsType`) stays as its maker set it.
    put(&mut os2, 4, if style.bold { 700 } else { 400 });
    let selection = u16::from_be_bytes([*os2.get(62)?, *os2.get(63)?]) & !0b10_0110_0001;
    let style_bits = (style.italic as u16) | (style.bold as u16) << 5 | ((!style.italic && !style.bold) as u16) << 6;
    put(&mut os2, 62, (selection | style_bits | 1 << 7) as i32);
    put(&mut head, 44, style.bold as i32 | (style.italic as i32) << 1);

    let sub = match (style.bold, style.italic) {
        (false, false) => "Regular",
        (true, false) => "Bold",
        (false, true) => "Italic",
        (true, true) => "Bold Italic",
    };
    let postscript: String =
        format!("{}-{sub}", style.family).chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect();
    let mut names: Vec<(u16, String)> = vec![
        (1, style.family.into()),
        (2, sub.into()),
        (3, postscript.clone()),
        (4, format!("{} {sub}", style.family)),
        (5, "Version 1.0".into()),
        (6, postscript),
    ];
    // The copyright and licence go with it.
    for id in [0u16, 13, 14] {
        names.extend(
            face.names().into_iter().find(|n| n.name_id == id && n.is_unicode()).and_then(|n| n.to_string()).map(|s| (id, s)),
        );
    }
    names.sort();
    let (mut records, mut strings) = (Vec::new(), Vec::new());
    for (id, text) in &names {
        let text: Vec<u8> = text.encode_utf16().flat_map(u16::to_be_bytes).collect();
        for v in [3, 1, 0x409, *id, text.len() as u16, strings.len() as u16] {
            records.extend(v.to_be_bytes());
        }
        strings.extend(text);
    }
    let mut name = Vec::new();
    for v in [0, names.len() as u16, 6 + records.len() as u16] {
        name.extend(v.to_be_bytes());
    }
    name.extend(records);
    name.extend(strings);

    // No glyph names; the underline and the slant stay.
    let mut post = table(b"post").unwrap_or_else(|| vec![0; 32]);
    post.resize(32, 0);
    post[..4].copy_from_slice(&[0, 3, 0, 0]);
    tables.extend([(*b"head", head), (*b"hhea", hhea), (*b"OS/2", os2), (*b"name", name), (*b"post", post)]);
    Some(crate::subset::sfnt(tables))
}
