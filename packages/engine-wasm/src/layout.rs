//! What is wrong with a page that compiled: text printed over text, hidden under a shape, cut off by a box or the
//! paper, too small or too faint to read. A model that writes a designed page (a poster, a newspaper, a worksheet with
//! placed labels) can't see any of it in Typst's diagnostics, which are about the source.
//!
//! Everything is read from the laid-out frames, in paint order, so it holds whatever made the page. The checks aim at
//! what no design means to do: a finding that is wrong costs a repair that breaks a good page. So single letters
//! (a cut-out headline's), a text painted twice (its shadow), watermarks and big type bleeding off the paper are left
//! alone.

use typst::layout::{Abs, Frame, FrameItem, Point, Rect, Transform};
use typst::syntax::Span;
use typst::text::TextItem;
use typst::visualize::{FillRule, Geometry, ImageKind, Paint};
use typst_layout::Page;

/// Below this size (points) print is hard to read.
const TINY: f64 = 5.0;
/// Characters of tiny text a page may hold: a superscript, a credit line.
const TINY_CHARS: usize = 60;
/// Type this big (points) may run off the paper or out of a box: a poster's.
const DISPLAY: f64 = 60.0;
/// WCAG contrast below which text is as good as invisible (large print asks for 3).
const FAINT: f64 = 1.5;
/// Points sampled along and across a run.
const ALONG: usize = 16;
const ACROSS: usize = 3;

pub struct Finding {
    pub code: &'static str,
    pub message: String,
    pub hint: &'static str,
    pub span: Span,
}

type Rgb = [f64; 3];

/// Something painted: what it covers, and its colour if it has one.
struct Painter {
    /// In the shape's own coordinates.
    area: Area,
    inverse: Transform,
    clips: Vec<Clip>,
    bounds: Rect,
    /// `None`: a gradient, a tiling, a picture.
    colour: Option<Rgb>,
    alpha: f64,
    z: usize,
}

enum Area {
    Rect(Rect),
    Curve(typst::visualize::Curve, FillRule),
}

impl Area {
    fn contains(&self, p: Point) -> bool {
        match self {
            Area::Rect(r) => p.x >= r.min.x && p.x <= r.max.x && p.y >= r.min.y && p.y <= r.max.y,
            Area::Curve(curve, rule) => curve.contains(*rule, p),
        }
    }
}

#[derive(Clone)]
struct Clip {
    area: std::rc::Rc<Area>,
    inverse: Transform,
}

/// A run of text: the band from its baseline to its capitals' height, where overprinting makes it unreadable.
struct Run {
    text: String,
    size: f64,
    span: Span,
    /// The band's origin (baseline, left), and its sides along and across the run.
    origin: (f64, f64),
    along: (f64, f64),
    across: (f64, f64),
    bounds: Rect,
    colour: Option<Rgb>,
    alpha: f64,
    stroked: bool,
    clips: Vec<Clip>,
    /// The glyphs' own boxes on the page; none for rotated text, whose boxes would be too big.
    glyphs: Vec<Rect>,
    z: usize,
}

impl Run {
    fn at(&self, u: f64, v: f64) -> Point {
        Point::new(
            Abs::pt(self.origin.0 + self.along.0 * u + self.across.0 * v),
            Abs::pt(self.origin.1 + self.along.1 * u + self.across.1 * v),
        )
    }

    fn samples(&self) -> impl Iterator<Item = Point> + '_ {
        (0..ALONG).flat_map(move |i| {
            (0..ACROSS).map(move |j| {
                self.at((i as f64 + 0.5) / ALONG as f64, (j as f64 + 0.5) / ACROSS as f64)
            })
        })
    }

    /// Where `p` is in the band: `(0..1, 0..1)` inside it.
    fn local(&self, p: Point) -> (f64, f64) {
        let (dx, dy) = (p.x.to_pt() - self.origin.0, p.y.to_pt() - self.origin.1);
        let det = self.along.0 * self.across.1 - self.along.1 * self.across.0;
        if det.abs() < 1e-9 {
            return (-1.0, -1.0);
        }
        (
            (dx * self.across.1 - dy * self.across.0) / det,
            (dy * self.along.0 - dx * self.along.1) / det,
        )
    }

    fn length(&self) -> f64 {
        self.along.0.hypot(self.along.1)
    }

    fn height(&self) -> f64 {
        self.across.0.hypot(self.across.1)
    }

    fn quote(&self) -> String {
        let text = self.text.trim();
        if text.chars().count() <= 40 {
            return format!("\"{text}\"");
        }
        format!("\"{}…\"", text.chars().take(38).collect::<String>().trim_end())
    }

    /// Letters and digits enough to be read as words, not a mark, a bullet or a cut-out letter.
    fn words(&self) -> bool {
        self.text.chars().filter(|c| c.is_alphanumeric()).count() >= 3
    }
}

#[derive(Default)]
struct Walker {
    runs: Vec<Run>,
    painters: Vec<Painter>,
    z: usize,
}

/// The findings on `page`, number `number` of the document.
pub fn check(page: &Page, number: usize) -> Vec<Finding> {
    let mut walker = Walker::default();
    walker.walk(&page.frame, Transform::identity(), &[]);
    let paper = match page.fill_or_white() {
        None => Some([1.0; 3]),
        Some(Paint::Solid(c)) => Some(rgb(&c).0),
        Some(_) => None,
    };
    let Walker { runs, painters, .. } = walker;
    let size = page.frame.size();
    let mut out = Findings { number, list: Vec::new() };

    let mut readable = Vec::with_capacity(runs.len());
    for (i, run) in runs.iter().enumerate() {
        let seen = visible(run, i, &runs, &painters, paper, (size.x.to_pt(), size.y.to_pt()), &mut out);
        readable.push(seen);
    }
    overprinted(&runs, &readable, &mut out);

    let tiny: Vec<&Run> = runs.iter().filter(|r| r.size < TINY && r.words() && r.alpha > 0.0).collect();
    if tiny.iter().map(|r| r.text.chars().count()).sum::<usize>() > TINY_CHARS {
        let smallest = tiny.iter().map(|r| r.size).fold(f64::INFINITY, f64::min);
        out.push(
            "layout/tiny-text",
            format!("text as small as {smallest:.1}pt, from {}: too small to read in print", tiny[0].quote()),
            "set running text at 7pt or more",
            tiny[0].span,
        );
    }
    out.list
}

struct Findings {
    number: usize,
    list: Vec<Finding>,
}

impl Findings {
    /// One finding a source location and problem: a paragraph's lines all have the paragraph's.
    fn push(&mut self, code: &'static str, message: String, hint: &'static str, span: Span) {
        if !span.is_detached() && self.list.iter().any(|f| f.code == code && f.span == span) {
            return;
        }
        self.list.push(Finding { code, message: format!("page {}: {message}", self.number), hint, span });
    }
}

/// Whether `run` can be read where it is, with a finding if it should be and can't.
fn visible(
    run: &Run,
    index: usize,
    runs: &[Run],
    painters: &[Painter],
    paper: Option<Rgb>,
    page: (f64, f64),
    out: &mut Findings,
) -> bool {
    if run.alpha < 0.05 && !run.stroked {
        return false;
    }
    let total = (ALONG * ACROSS) as f64;
    let off = |p: &Point| p.x.to_pt() < 0.0 || p.y.to_pt() < 0.0 || p.x.to_pt() > page.0 || p.y.to_pt() > page.1;
    let share = |test: &dyn Fn(&Point) -> bool| run.samples().filter(|p| test(p)).count() as f64 / total;
    // The first and last letters, which a long line loses while most of it stays.
    let end = (run.size * 0.25 / run.length().max(1e-6)).min(0.5);
    let ends = [run.at(end, 0.5), run.at(1.0 - end, 0.5)];

    if run.words() && run.size < DISPLAY {
        let outside = share(&off);
        if outside > 0.3 || ends.iter().any(|p| off(p)) {
            out.push(
                "layout/off-page",
                format!("{} runs off the paper", run.quote()),
                "move it, make it smaller, or let it wrap in a box of a fixed width",
                run.span,
            );
            return outside < 0.7;
        }
        let cut = share(&|p| run.clips.iter().any(|c| !c.contains(*p)));
        if cut > 0.3 || ends.iter().any(|p| run.clips.iter().any(|c| !c.contains(*p))) {
            let how = if cut > 0.95 { "doesn't show: it is outside" } else { "is cut off by" };
            out.push(
                "layout/clipped-text",
                format!("{} {how} the box that clips it", run.quote()),
                "give the box more height or width, or put less in it",
                run.span,
            );
            return cut < 0.7;
        }
    }

    let near: Vec<&Painter> = painters.iter().filter(|p| meet(&p.bounds, &run.bounds)).collect();
    // The same words painted again over or under it: a shadow, or an outline made of copies.
    let shadow = runs.iter().enumerate().any(|(i, r)| i != index && r.text == run.text && meet(&r.bounds, &run.bounds));
    let over = |p: &Point| near.iter().any(|q| q.z > run.z && q.alpha > 0.85 && q.contains(*p));
    let hidden = share(&over);
    if hidden > 0.35 {
        if run.words() && !shadow {
            out.push(
                "layout/hidden-text",
                format!("{} is hidden under something painted after it", run.quote()),
                "place the text after the shape or picture that covers it, or move one of them",
                run.span,
            );
        }
        return false;
    }

    // Its colour on what is under it, where both are known.
    let Some(colour) = run.colour else { return true };
    let (mut faint, mut known) = (0, 0);
    for p in run.samples() {
        let mut under = paper;
        for q in near.iter().filter(|q| q.z < run.z && q.contains(p)) {
            under = match (q.colour, under) {
                (Some(c), _) if q.alpha > 0.99 => Some(c),
                (Some(c), Some(u)) => Some(mix(c, u, q.alpha)),
                _ => None,
            };
        }
        if let Some(under) = under {
            known += 1;
            if contrast(mix(colour, under, run.alpha), under) < FAINT {
                faint += 1;
            }
        }
    }
    if known * 2 > ALONG * ACROSS && faint * 10 > known * 6 {
        // A watermark or a ghosted numeral is big, pale on purpose and painted first.
        if run.words() && !run.stroked && !shadow && run.size < DISPLAY / 2.0 {
            out.push(
                "layout/low-contrast",
                format!("{} is almost the colour of what is behind it", run.quote()),
                "set it in a colour that stands out from its background",
                run.span,
            );
        }
        return false;
    }
    true
}

/// Pairs of runs printed over each other.
fn overprinted(runs: &[Run], readable: &[bool], out: &mut Findings) {
    let mut order: Vec<usize> = (0..runs.len()).filter(|&i| readable[i] && runs[i].words()).collect();
    let top = |r: &Run| r.glyphs.iter().map(|g| g.min.y).fold(r.bounds.min.y, Abs::min);
    let bottom = |r: &Run| r.glyphs.iter().map(|g| g.max.y).fold(r.bounds.max.y, Abs::max);
    order.sort_by(|&a, &b| top(&runs[a]).to_pt().total_cmp(&top(&runs[b]).to_pt()));
    let mut found: Vec<(usize, usize)> = Vec::new();
    for (k, &i) in order.iter().enumerate() {
        for &j in &order[k + 1..] {
            if top(&runs[j]) >= bottom(&runs[i]) {
                break;
            }
            // The smaller of the two, sampled in the larger one's band.
            let (small, large) = if runs[i].size <= runs[j].size { (i, j) } else { (j, i) };
            let (s, l) = (&runs[small], &runs[large]);
            if s.text == l.text || s.alpha < 0.4 || l.alpha < 0.4 {
                continue;
            }
            if touching(s, l) >= 2 {
                found.push((i.min(j), i.max(j)));
                continue;
            }
            if !meet(&s.bounds, &l.bounds) {
                continue;
            }
            // How much of the smaller one's height, and what length of it, is inside.
            let (mut deepest, mut columns) = (0, 0);
            for u in 0..ALONG * 4 {
                let inside = (0..8)
                    .filter(|&v| {
                        let p = s.at((u as f64 + 0.5) / (ALONG * 4) as f64, (v as f64 + 0.5) / 8.0);
                        let (a, b) = l.local(p);
                        (0.0..=1.0).contains(&a) && (0.0..=1.0).contains(&b)
                    })
                    .count();
                if inside >= 2 {
                    columns += 1;
                }
                deepest = deepest.max(inside);
            }
            let length = s.length() * columns as f64 / (ALONG * 4) as f64;
            if length > 3.0_f64.max(s.size * 0.4) && deepest as f64 / 8.0 * s.height() > 1.0 {
                found.push((i.min(j), i.max(j)));
            }
        }
    }
    found.sort();
    for (first, second) in found {
        out.push(
            "layout/overlap",
            format!("{} is printed over {}", runs[second].quote(), runs[first].quote()),
            "text laid out in the flow can't collide: check fixed heights, negative space and `place`, and make room",
            runs[second].span,
        );
    }
}

/// Glyphs of `small` that run into one of `large`'s: a descender in the letters of the line below. Lines set tight
/// graze each other, so a glyph counts when an eighth of the smaller of the two is inside the other.
fn touching(small: &Run, large: &Run) -> usize {
    let area = |r: &Rect| (r.max.x - r.min.x).to_pt().max(0.0) * (r.max.y - r.min.y).to_pt().max(0.0);
    let hits = |g: &&Rect| {
        large.glyphs.iter().any(|h| {
            let shared = Rect::new(g.min.max(h.min), g.max.min(h.max));
            meet(g, h) && area(&shared) > area(g).min(area(h)) * 0.125
        })
    };
    small.glyphs.iter().filter(hits).count()
}

impl Walker {
    fn walk(&mut self, frame: &Frame, ts: Transform, clips: &[Clip]) {
        for (pos, item) in frame.items() {
            let ts = ts.pre_concat(Transform::translate(pos.x, pos.y));
            self.z += 1;
            match item {
                FrameItem::Group(group) => {
                    let ts = ts.pre_concat(group.transform);
                    match (&group.clip, ts.invert()) {
                        (Some(curve), Some(inverse)) => {
                            let mut inner = clips.to_vec();
                            inner.push(Clip {
                                area: std::rc::Rc::new(Area::Curve(curve.clone(), FillRule::NonZero)),
                                inverse,
                            });
                            self.walk(&group.frame, ts, &inner);
                        }
                        _ => self.walk(&group.frame, ts, clips),
                    }
                }
                FrameItem::Text(text) => self.text(text, ts, clips),
                FrameItem::Shape(shape, _) => {
                    let Some(fill) = &shape.fill else { continue };
                    let (colour, alpha) = match fill {
                        Paint::Solid(c) => {
                            let (c, a) = rgb(c);
                            (Some(c), a)
                        }
                        _ => (None, 1.0),
                    };
                    let rect = shape.geometry.bbox(None);
                    let area = match &shape.geometry {
                        Geometry::Line(_) => continue,
                        Geometry::Rect(_) => Area::Rect(rect),
                        Geometry::Curve(curve) => Area::Curve(curve.clone(), shape.fill_rule),
                    };
                    self.paint(area, rect, ts, clips, colour, alpha);
                }
                FrameItem::Image(image, size, _) => {
                    // What shows through a picture with transparency isn't known: it covers nothing, and hides the
                    // colour under it.
                    let opaque = match image.kind() {
                        ImageKind::Raster(raster) => !raster.dynamic().color().has_alpha(),
                        _ => false,
                    };
                    let rect = Rect::new(Point::zero(), size.to_point());
                    self.paint(Area::Rect(rect), rect, ts, clips, None, if opaque { 1.0 } else { 0.5 });
                }
                FrameItem::Link(..) | FrameItem::Tag(_) => {}
            }
        }
    }

    fn paint(&mut self, area: Area, rect: Rect, ts: Transform, clips: &[Clip], colour: Option<Rgb>, alpha: f64) {
        let Some(inverse) = ts.invert() else { return };
        if alpha < 0.02 {
            return;
        }
        self.painters.push(Painter {
            area,
            inverse,
            clips: clips.to_vec(),
            bounds: bounds(rect, ts),
            colour,
            alpha,
            z: self.z,
        });
    }

    fn text(&mut self, text: &TextItem, ts: Transform, clips: &[Clip]) {
        if text.text.trim().is_empty() {
            return;
        }
        let size = text.size.to_pt();
        let cap = text.font.metrics().cap_height.at(text.size).to_pt().clamp(size * 0.4, size * 0.8);
        // Without the spaces at the ends: a line's last one hangs over its box.
        let blank = |g: &&typst::text::Glyph| {
            text.text.get(g.range()).is_some_and(|s| s.trim().is_empty())
        };
        let width = |g: &typst::text::Glyph| g.x_advance.at(text.size).to_pt();
        let lead: f64 = text.glyphs.iter().take_while(blank).map(width).sum();
        let trail: f64 = text.glyphs.iter().rev().take_while(blank).map(width).sum();
        let right = text.width().to_pt() - trail;
        if right <= lead {
            return;
        }
        let rect = Rect::new(
            Point::new(Abs::pt(lead), Abs::pt(-cap)),
            Point::new(Abs::pt(right), Abs::zero()),
        );
        let corner = |x: f64, y: f64| Point::new(Abs::pt(x), Abs::pt(y)).transform(ts);
        let (o, a, b) = (corner(lead, 0.0), corner(right, 0.0), corner(lead, -cap));
        let side = |p: Point| ((p.x - o.x).to_pt(), (p.y - o.y).to_pt());
        let across = side(b);
        let (colour, alpha) = match &text.fill {
            Paint::Solid(c) => {
                let (c, a) = rgb(c);
                (Some(c), a)
            }
            _ => (None, 1.0),
        };
        let mut glyphs = Vec::new();
        if ts.kx.abs().get() < 1e-3 && ts.ky.abs().get() < 1e-3 {
            let mut x = Abs::zero();
            for g in &text.glyphs {
                if let Some(b) = text.font.ttf().glyph_bounding_box(ttf_parser::GlyphId(g.id)) {
                    let em = |v: i16| text.font.to_em(v).at(text.size);
                    let left = x + g.x_offset.at(text.size);
                    let up = g.y_offset.at(text.size);
                    let rect = Rect::new(
                        Point::new(left + em(b.x_min), -up - em(b.y_max)),
                        Point::new(left + em(b.x_max), -up - em(b.y_min)),
                    );
                    glyphs.push(bounds(rect, ts));
                }
                x += g.x_advance.at(text.size);
            }
        }
        self.runs.push(Run {
            text: text.text.to_string(),
            size: size * across.0.hypot(across.1) / cap,
            span: text.glyphs.iter().find(|g| !blank(g)).map_or(Span::detached(), |g| g.span.0),
            origin: (o.x.to_pt(), o.y.to_pt()),
            along: side(a),
            across,
            bounds: bounds(rect, ts),
            colour,
            alpha,
            stroked: text.stroke.is_some(),
            clips: clips.to_vec(),
            glyphs,
            z: self.z,
        });
    }
}

impl Clip {
    fn contains(&self, p: Point) -> bool {
        self.area.contains(p.transform(self.inverse))
    }
}

impl Painter {
    fn contains(&self, p: Point) -> bool {
        self.area.contains(p.transform(self.inverse)) && self.clips.iter().all(|c| c.contains(p))
    }
}

fn bounds(rect: Rect, ts: Transform) -> Rect {
    let corners = [rect.min, Point::new(rect.max.x, rect.min.y), Point::new(rect.min.x, rect.max.y), rect.max]
        .map(|p| p.transform(ts));
    let min = corners.iter().fold(corners[0], |a, p| a.min(*p));
    let max = corners.iter().fold(corners[0], |a, p| a.max(*p));
    Rect::new(min, max)
}

fn meet(a: &Rect, b: &Rect) -> bool {
    a.min.x < b.max.x && b.min.x < a.max.x && a.min.y < b.max.y && b.min.y < a.max.y
}

fn rgb(color: &typst::visualize::Color) -> (Rgb, f64) {
    let [r, g, b, a] = color.to_process().to_rgb().into_format::<f32, f32>().into();
    ([r as f64, g as f64, b as f64], a as f64)
}

fn mix(over: Rgb, under: Rgb, alpha: f64) -> Rgb {
    [0, 1, 2].map(|i| over[i] * alpha + under[i] * (1.0 - alpha))
}

/// WCAG 2's contrast ratio, 1 to 21.
fn contrast(a: Rgb, b: Rgb) -> f64 {
    let light = |c: Rgb| {
        let [r, g, b] = c.map(|v| if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) });
        0.2126 * r + 0.7152 * g + 0.0722 * b
    };
    let (a, b) = (light(a), light(b));
    (a.max(b) + 0.05) / (a.min(b) + 0.05)
}
