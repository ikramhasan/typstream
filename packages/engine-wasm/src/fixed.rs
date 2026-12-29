//! The DOCX model of a free layout (`// layout: free`): each page as positioned text boxes, pictures and shapes, in
//! paint order.
//!
//! A worksheet's DOCX is a flow of paragraphs and tables, which Word lays out again (docx.rs). A newspaper page has no
//! such flow: headlines, columns and photographs are where the design put them, over and next to each other. So here
//! nothing is left to Word but the lines of a paragraph: every story is a text box where Typst set it, its text one
//! editable run of words, every photograph a picture, every rule and panel a shape.
//!
//! Text. Runs on a baseline are a line; a paragraph's lines set alike are a paragraph, consecutive ones in a column a
//! box. Word breaks lines greedily where Typst looks at the whole paragraph, so each line that Word would break
//! elsewhere (the next word would still have fitted, or its own words wouldn't) is held: a line break after it, or its
//! letters a hair closer. The others wrap on their own, and go on doing so when the text is edited. Typst's hyphens are
//! soft hyphens.
//!
//! An equation set on one line (`$x + 1$`, `$a_1$`) is text as well.
//!
//! What Word can't draw the same (built-up equations, gradients, outlined or half-hidden text, skewed or irregularly clipped things, a
//! hundred little shapes that are one drawing) is a picture.

use std::collections::HashMap;

use serde_json::{json, Map, Value as Json};
use typst::foundations::Value;
use typst::introspection::{Location, Tag};
use typst::layout::{Abs, Frame, FrameItem, GroupItem, Point, Size, Transform};
use typst::syntax::Span;
use typst::text::{FontInstance, FontStyle, TextItem};
use typst::visualize::{Curve, CurveItem, FillRule, FixedStroke, Geometry, ImageKind, Paint, Shape};
use typst_layout::{Page, PagedDocument};

use crate::docx::Model;
use crate::picture::{self, Picture};
use crate::statics::{self, DESCENT};

/// Word's biggest page side, points (22 inches). A bigger page is written smaller.
const MAX_SIDE: f64 = 1584.0;
/// Shapes in a row, with no text between them, that are a drawing rather than rules and panels.
const DRAWING: usize = 40;
/// A photograph's resolution, pixels per point (220 DPI), and its JPEG quality.
const PHOTO: f64 = 220.0 / 72.0;
const QUALITY: u8 = 86;

/// The most pixels of a picture of what Word can't draw, and of one that is only a gradient, which needs fewer: a
/// gradient takes about half a second a million pixels, and an export has ten seconds.
const PIXELS: f64 = 6e6;
const SOFT_PIXELS: f64 = 1.5e6;
/// How far apart, in points, things that only a picture draws are one picture.
const APART: f64 = 18.0;
/// More pictures than this in a row are a scattered pattern: one picture, on its backdrop's if it has one.
const SCATTERED: usize = 6;
/// The tallest shape, in the text's size, that is part of a line: a highlight, an underline, a filled inline box.
const INLINE: f64 = 2.0;

type Box4 = (f64, f64, f64, f64);

fn overlap_by(a: Box4, b: Box4, by: f64) -> bool {
    a.0.max(b.0) + by < a.2.min(b.2) && a.1.max(b.1) + by < a.3.min(b.3)
}
fn union(a: Box4, b: Box4) -> Box4 {
    (a.0.min(b.0), a.1.min(b.1), a.2.max(b.2), a.3.max(b.3))
}
fn size_of(b: Box4) -> f64 {
    (b.2 - b.0).max(0.0) * (b.3 - b.1).max(0.0)
}

/// An object as the writer places it, its place in the paint order, and what it covers there.
struct Placed {
    z: usize,
    cover: Option<Box4>,
    json: Json,
}

/// The model of `doc`'s pages.
pub fn model(doc: &PagedDocument) -> Model {
    let mut out = Out::default();
    let pages: Vec<Json> = doc.pages().iter().enumerate().map(|(i, page)| out.page(i, page)).collect();
    let (fonts, data) = out.fonts.finish();
    Model {
        json: json!({ "sections": [], "lists": [], "fixed": pages, "fonts": fonts, "pictures": out.picture_json }).to_string(),
        fonts: data,
        pictures: out.pictures,
        fallbacks: out.fallbacks,
    }
}

// --- What is on a page --------------------------------------------------------------------------------------------

/// A run of text, in the coordinates of its own direction: `u` along the baseline, `v` down.
#[derive(Clone)]
struct Piece {
    theta: f64,
    u: f64,
    v: f64,
    /// To the end of its ink, and with the spaces after it.
    ink: f64,
    advance: f64,
    /// Its width as Word sets it, with spaces as the font has them, without those at its end.
    natural: f64,
    space: f64,
    /// Its first word's, up to a space.
    first_word: f64,
    size: f64,
    font: usize,
    color: String,
    alpha: f64,
    text: String,
    tracking: f64,
    rtl: bool,
    lang: String,
    /// Above the line's baseline (a superscript).
    raise: f64,
    /// A script drawn with the font's own small glyphs, at the text's size on its baseline: Word's.
    script: Option<&'static str>,
    /// Room after it that no space in its text makes: an operator's, a box's inset.
    gap: f64,
    /// Where its first and last glyphs (from the left) are from: a letter drawn in parts is in two pieces.
    from: [(Span, u16); 2],
    /// As Typst drew it, and where, for a picture.
    item: FrameItem,
    span: Span,
    /// How many objects were painted before it: a highlight among them is under it.
    z: usize,
}

#[derive(Clone)]
struct Line {
    pieces: Vec<Piece>,
    theta: f64,
    v: f64,
    size: f64,
    par: Option<Location>,
    /// The cell or placed box it is in.
    inside: Option<Location>,
    justify: bool,
    /// Its place in the paint order.
    z: usize,
}

struct Clip {
    curve: Curve,
    ts: Transform,
    /// The curve's bounds on the page, if it is an upright rectangle there.
    rect: Option<Box4>,
    bounds: Box4,
}

/// What an equation draws, until all of it is there to tell whether it is a line of text.
enum Held {
    Text { text: TextItem, ts: Transform, clips: Vec<std::rc::Rc<Clip>>, parent: (Transform, Size), mark: bool },
    Shape { shape: Shape, ts: Transform, clips: Vec<std::rc::Rc<Clip>>, parent: (Transform, Size) },
}

enum Object {
    Line(Line),
    /// Drawn as Word draws it, `item` for when it is part of a drawing after all.
    Shape { json: Json, bounds: Box4, filled: bool, item: FrameItem },
    /// Only a picture draws it.
    Art { bounds: Box4, item: FrameItem },
    Photo { bounds: Box4, item: FrameItem, density: f64, alt: Option<String> },
}

#[derive(Default)]
struct Out {
    fonts: Fonts,
    pictures: Vec<Picture>,
    picture_json: Vec<Json>,
    fallbacks: Vec<(Span, &'static str)>,
    /// The page being read.
    page: usize,
    /// The equation that goes on on the next page.
    equation: Option<Location>,
}

struct Walker<'a> {
    out: &'a mut Out,
    objects: Vec<Object>,
    page: Size,
    /// The hard frame being walked and where it is: what a gradient or a tiling in a text spans.
    parent: (Transform, Size),
    links: Vec<(Box4, String)>,
    /// The paragraph being laid out, and whether it is justified.
    par: Option<(Location, bool)>,
    /// Each paragraph's last line so far: a box that doesn't end with it goes on elsewhere.
    ends: HashMap<Location, usize>,
    /// The `super`s and `sub`s open here.
    scripts: Vec<(Location, &'static str)>,
    /// The equation being laid out.
    equation: Option<(Location, Vec<Held>)>,
    /// Whether that began on an earlier page.
    carried: bool,
    /// A header or footer being read while an equation is open, and that equation.
    aside: Option<(Location, Location)>,
    /// The cells and placed boxes open here.
    inside: Vec<Location>,
}

impl Out {
    fn page(&mut self, index: usize, page: &Page) -> Json {
        self.page = index;
        let size = page.frame.size();
        let scale = (MAX_SIDE / size.x.to_pt().max(size.y.to_pt())).min(1.0);
        let (width, height) = (size.x.to_pt() * scale, size.y.to_pt() * scale);
        let size = Size::new(Abs::pt(width), Abs::pt(height));
        let ts = Transform::scale(typst::layout::Ratio::new(scale), typst::layout::Ratio::new(scale));
        let parent = (ts, page.frame.size());
        let equation = self.equation.take().map(|loc| (loc, Vec::new()));
        let mut walker = Walker {
            out: self,
            objects: Vec::new(),
            page: size,
            parent,
            links: Vec::new(),
            par: None,
            ends: HashMap::new(),
            scripts: Vec::new(),
            carried: equation.is_some(),
            equation,
            aside: None,
            inside: Vec::new(),
        };
        if let Some(fill) = page.fill_or_white().filter(|f| !matches!(f, Paint::Solid(c) if hex(c).0 == "FFFFFF")) {
            let shape = Geometry::Rect(size).filled(fill);
            walker.shape(&shape, Transform::identity(), &[]);
        }
        walker.walk(&page.frame, ts, &[]);
        walker.set_aside();
        let Walker { objects, links, ends, .. } = walker;
        let objects = self.objects(objects, &links, &ends, (width, height));
        json!({ "width": round(width), "height": round(height), "objects": objects })
    }

    /// Objects as the writer places them: text boxes, pictures and shapes.
    fn objects(
        &mut self,
        objects: Vec<Object>,
        links: &[(Box4, String)],
        ends: &HashMap<Location, usize>,
        page: (f64, f64),
    ) -> Vec<Json> {
        // Where the drawings are: shapes in a row, and what must be a picture next to each other.
        let mut out: Vec<Placed> = Vec::new();
        let mut lines: Vec<Line> = Vec::new();
        // What is painted over what is under it, by its place in the paint order.
        let mut covers: Vec<(usize, Box4)> = Vec::new();
        let mut run: Vec<Object> = Vec::new();
        let mut at = 0;
        let flush = |this: &mut Self, run: &mut Vec<Object>, at: usize, out: &mut Vec<Placed>| {
            let drawing = run.len() >= DRAWING;
            let mut art: Vec<(Box4, FrameItem)> = Vec::new();
            let start = at - run.len();
            for (i, object) in run.drain(..).enumerate() {
                match object {
                    Object::Shape { json, bounds, item, filled } => {
                        if drawing {
                            art.push((bounds, item));
                        } else {
                            this.art(&mut art, start + i, page, out);
                            out.push(Placed { z: start + i, cover: filled.then_some(bounds), json });
                        }
                    }
                    Object::Art { bounds, item } => art.push((bounds, item)),
                    _ => {}
                }
            }
            this.art(&mut art, at, page, out);
        };
        for object in objects {
            match object {
                Object::Line(line) => {
                    flush(self, &mut run, at, &mut out);
                    lines.push(line);
                }
                Object::Photo { bounds, item, density, alt } => {
                    flush(self, &mut run, at, &mut out);
                    covers.push((at, bounds));
                    if let Some(json) = self.photo(bounds, item, density, alt) {
                        out.push(Placed { z: at, cover: Some(bounds), json });
                    }
                }
                Object::Shape { bounds, filled, .. } => {
                    if filled {
                        covers.push((at, bounds));
                    }
                    run.push(object);
                }
                Object::Art { bounds, .. } => {
                    covers.push((at, bounds));
                    run.push(object);
                }
            }
            at += 1;
        }
        flush(self, &mut run, at, &mut out);
        let frames = frames(lines, ends, &covers);
        // A box is painted at once, where its first line is: what lies under a later line's words (a highlight, a
        // filled inline box) goes under the box.
        for frame in &frames {
            let pieces = || frame.blocks.iter().flat_map(|b| &b.lines).flat_map(|l| &l.pieces);
            let last = pieces().map(|p| p.z).max().unwrap_or(0);
            for o in out.iter_mut().filter(|o| o.z > frame.z && o.z < last) {
                if o.cover.is_some_and(|c| pieces().any(|p| p.z > o.z && overlap_by(c, p.area(0.0, 0.8, 0.2), 0.5))) {
                    o.z = frame.z;
                }
            }
        }
        for frame in frames {
            if frame.display() {
                self.turned(frame, page, &mut out);
                continue;
            }
            out.push(Placed { z: frame.z, cover: None, json: frame.json(links) });
        }
        // (Stable: what went under a box was placed before it.)
        out.sort_by_key(|o| o.z);
        out.into_iter().map(|o| o.json).collect()
    }

    fn picture(&mut self, bounds: Box4, picture: Picture, format: Option<&str>, alt: Option<String>, text: String) -> Json {
        let mut meta = Map::new();
        for (k, v) in [("width", picture.width), ("height", picture.height), ("x", picture.x), ("y", picture.y)] {
            meta.insert(k.into(), json!(round(v)));
        }
        meta.insert("page".into(), json!(self.page));
        if !text.is_empty() {
            meta.insert("text".into(), json!(text));
        }
        if let Some(alt) = alt {
            meta.insert("alt".into(), json!(alt));
        }
        if let Some(format) = format {
            meta.insert("format".into(), json!(format));
        }
        self.pictures.push(picture);
        self.picture_json.push(Json::Object(meta));
        json!({
            "type": "picture", "index": self.pictures.len() - 1,
            "x": round(bounds.0), "y": round(bounds.1), "width": round(bounds.2 - bounds.0), "height": round(bounds.3 - bounds.1),
        })
    }

    /// A turned headline as a picture: Word turns a text box's words with it, other apps leave them level.
    fn turned(&mut self, frame: TextFrame, page: (f64, f64), out: &mut Vec<Placed>) {
        let z = frame.z;
        let pieces = frame.blocks.into_iter().flat_map(|b| b.lines).flat_map(|l| l.pieces);
        let mut art = Vec::new();
        for p in pieces {
            let bounds = p.area(0.2, 1.2, 0.5);
            if p.text.chars().filter(|c| c.is_alphanumeric()).count() > 2 && !self.fallbacks.iter().any(|(s, _)| *s == p.span) {
                self.fallbacks.push((p.span, "a turned headline"));
            }
            art.push((bounds, p.item));
        }
        self.art(&mut art, z + 1, page, out);
    }

    /// Pictures of `art`, what is near each other in one: a union of things far apart would be a picture of the page.
    fn art(&mut self, art: &mut Vec<(Box4, FrameItem)>, z: usize, page: (f64, f64), out: &mut Vec<Placed>) {
        let mut groups: Vec<(Box4, Vec<FrameItem>)> = Vec::new();
        for (b, item) in art.drain(..) {
            let b = (b.0.max(0.0), b.1.max(0.0), b.2.min(page.0), b.3.min(page.1));
            let mut into = None;
            for (i, (g, _)) in groups.iter().enumerate().rev() {
                // A headline on a page's gradient is sharp on its own, and the gradient small.
                let backdrop = size_of(*g) > 1e5 && size_of(*g) > 8.0 * size_of(b);
                if !backdrop && overlap_by((g.0 - APART, g.1 - APART, g.2 + APART, g.3 + APART), b, 0.0) {
                    into = Some(i);
                    break;
                }
                // It is over that one, so it can't go in one below.
                if overlap_by(*g, b, 0.0) {
                    break;
                }
            }
            match into {
                Some(i) => {
                    groups[i].0 = union(groups[i].0, b);
                    groups[i].1.push(item);
                }
                None => groups.push((b, vec![item])),
            }
        }
        if groups.len() > SCATTERED {
            let rest = groups.split_off(usize::from(size_of(groups[0].0) > 1e5 && groups[0].1.iter().all(soft)));
            let whole = rest.iter().skip(1).fold(rest[0].0, |a, (b, _)| union(a, *b));
            groups.push((whole, rest.into_iter().flat_map(|(_, items)| items).collect()));
        }
        for (b, items) in groups {
            // Whole hundredths of a point, as the model rounds.
            let at = |v: f64, up: bool| if up { (v * 100.0).ceil() / 100.0 } else { (v * 100.0).floor() / 100.0 };
            let b = (at(b.0, false), at(b.1, false), at(b.2, true), at(b.3, true));
            let most = if items.iter().all(soft) { SOFT_PIXELS } else { PIXELS };
            // As pixels: LibreOffice draws typst-svg's translucent colours black, and steps its gradients.
            let mut text = String::new();
            items.iter().for_each(|item| words(item, &mut text));
            if let Some(p) = picture::pixels(items, (b.0, b.1, b.2 - b.0, b.3 - b.1), most) {
                let json = self.picture(b, p, None, None, text);
                out.push(Placed { z: z.saturating_sub(1), cover: Some(b), json });
            }
        }
    }

    fn photo(&mut self, bounds: Box4, item: FrameItem, density: f64, alt: Option<String>) -> Option<Json> {
        let room = (bounds.0, bounds.1, bounds.2 - bounds.0, bounds.3 - bounds.1);
        let p = picture::photo(&item, room, density.min(PHOTO), QUALITY)?;
        Some(self.picture(bounds, p, Some("jpeg"), alt, String::new()))
    }
}

/// The text of what a picture draws.
fn words(item: &FrameItem, out: &mut String) {
    match item {
        FrameItem::Group(g) => g.frame.items().for_each(|(_, i)| words(i, out)),
        FrameItem::Text(t) => {
            if !out.is_empty() {
                out.push(' ');
            }
            out.push_str(&t.text);
        }
        _ => {}
    }
}

/// Only filled rectangles: a gradient, without an edge or a letter that needs a fine picture.
fn soft(item: &FrameItem) -> bool {
    match item {
        FrameItem::Group(g) => g.clip.as_ref().is_none_or(is_rect) && g.frame.items().all(|(_, i)| soft(i)),
        FrameItem::Shape(s, _) => {
            let rect = match &s.geometry {
                Geometry::Rect(_) => true,
                Geometry::Curve(c) => is_rect(c),
                Geometry::Line(_) => false,
            };
            rect && s.stroke.is_none() && !matches!(s.fill, Some(Paint::Tiling(_)))
        }
        _ => false,
    }
}

impl Piece {
    /// Where it is on the page: `up` and `down` from its baseline and `side` past its ends, in its size.
    fn area(&self, side: f64, up: f64, down: f64) -> Box4 {
        let (sin, cos) = self.theta.sin_cos();
        let (u0, u1) = (self.u - side * self.size, self.u + self.ink + side * self.size);
        let (v0, v1) = (self.v - up * self.size, self.v + down * self.size);
        [(u0, v0), (u1, v0), (u0, v1), (u1, v1)]
            .map(|(u, v)| (u * cos - v * sin, u * sin + v * cos))
            .iter()
            .fold((f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY), |b, p| {
                (b.0.min(p.0), b.1.min(p.1), b.2.max(p.0), b.3.max(p.1))
            })
    }
}

// --- The pages, read ----------------------------------------------------------------------------------------------

impl Walker<'_> {
    fn walk(&mut self, frame: &Frame, ts: Transform, clips: &[std::rc::Rc<Clip>]) {
        let all = frame.items().as_slice();
        for (i, (pos, item)) in all.iter().enumerate() {
            let ts = ts.pre_concat(Transform::translate(pos.x, pos.y));
            match item {
                FrameItem::Group(group) => {
                    let ts = ts.pre_concat(group.transform);
                    let parent = self.parent;
                    if group.frame.kind().is_hard() {
                        self.parent = (ts, group.frame.size());
                    }
                    match &group.clip {
                        Some(curve) => {
                            let mut inner = clips.to_vec();
                            let bounds = bounds(curve, ts);
                            inner.push(std::rc::Rc::new(Clip {
                                rect: (is_rect(curve) && upright(ts)).then_some(bounds),
                                curve: curve.clone(),
                                ts,
                                bounds,
                            }));
                            self.walk(&group.frame, ts, &inner);
                        }
                        None => self.walk(&group.frame, ts, clips),
                    }
                    self.parent = parent;
                }
                FrameItem::Text(text) => {
                    // An Arabic letter's dots, an Indic vowel sign: an item of its own that repeats its letter's text.
                    let blank = text.text.chars().all(char::is_whitespace);
                    // (Spaced letters give it a width; the font has none for it.)
                    let repeats = |j: Option<usize>| match j.and_then(|j| all.get(j)) {
                        Some((_, FrameItem::Text(other))) => other.text.contains(text.text.as_str()),
                        _ => false,
                    };
                    let bare = text.text.chars().any(complex)
                        && text.glyphs.iter().all(|g| text.font.x_advance(g.id).is_none_or(|a| a.get().abs() < 1e-6))
                        && (repeats(i.checked_sub(1)) || repeats(Some(i + 1)));
                    let mark = !blank && (bare || crate::text::mark(all, i, text));
                    if let Some((_, held)) = &mut self.equation {
                        held.push(Held::Text { text: text.clone(), ts, clips: clips.to_vec(), parent: self.parent, mark });
                    } else if mark {
                        self.mark(text, ts);
                    } else {
                        self.text(text, ts, clips);
                    }
                }
                FrameItem::Shape(shape, _) => match &mut self.equation {
                    Some((_, held)) => {
                        held.push(Held::Shape { shape: shape.clone(), ts, clips: clips.to_vec(), parent: self.parent });
                    }
                    None => self.shape(shape, ts, clips),
                },
                FrameItem::Image(image, size, _) => {
                    let rect = Curve::rect(*size);
                    let full = bounds(&rect, ts);
                    let Some(shown) = self.shown(full, clips) else { continue };
                    let item = wrap(item.clone(), ts, clips, self.parent);
                    let opaque = match image.kind() {
                        ImageKind::Raster(r) => !r.dynamic().color().has_alpha(),
                        _ => false,
                    };
                    if opaque && upright(ts) && clips.iter().all(|c| c.rect.is_some()) {
                        let density = image.width() / (full.2 - full.0).max(1.0);
                        let alt = image.alt().map(Into::into);
                        self.objects.push(Object::Photo { bounds: shown, item, density, alt });
                    } else {
                        self.objects.push(Object::Art { bounds: shown, item });
                    }
                }
                FrameItem::Link(typst::model::Destination::Url(url), size) => {
                    self.links.push((bounds(&Curve::rect(*size), ts), url.to_string()));
                }
                FrameItem::Link(..) => {}
                FrameItem::Tag(Tag::Start(elem, _)) => {
                    if let (true, Some(loc)) = (elem.func().name() == "par", elem.location()) {
                        let justify = elem.get_by_name("justify").ok() == Some(Value::Bool(true));
                        self.par = Some((loc, justify));
                    }
                    let script = match elem.func().name() {
                        "super" => Some("superscript"),
                        "sub" => Some("subscript"),
                        _ => None,
                    };
                    if let (Some(script), Some(loc)) = (script, elem.location()) {
                        self.scripts.push((loc, script));
                    }
                    if let (true, None, Some(loc)) = (elem.func().name() == "equation", &self.equation, elem.location()) {
                        self.equation = Some((loc, Vec::new()));
                        self.carried = false;
                    }
                    if let (true, Some(loc)) = (matches!(elem.func().name(), "cell" | "place"), elem.location()) {
                        self.inside.push(loc);
                    }
                    // The end of a page's last equation is on the next page: what the footer and that page's header
                    // draw before it isn't the equation's.
                    if let (true, Some(loc), Some((open, _))) = (elem.func().name() == "artifact", elem.location(), &self.equation) {
                        let open = *open;
                        self.set_aside();
                        if self.carried {
                            self.aside = Some((loc, open));
                        }
                    }
                }
                FrameItem::Tag(Tag::End(loc, ..)) => {
                    if self.par.is_some_and(|(open, _)| open == *loc) {
                        self.par = None;
                    }
                    self.scripts.retain(|(l, _)| l != loc);
                    self.inside.retain(|l| l != loc);
                    if let Some((_, open)) = self.aside.take_if(|(artifact, _)| artifact == loc) {
                        self.out.equation = None;
                        self.equation = Some((open, Vec::new()));
                    }
                    // Over, wherever it is kept: a footnote's separator in the column it ended put it aside too.
                    self.out.equation.take_if(|open| open == loc);
                    self.aside.take_if(|(_, open)| open == loc);
                    if self.equation.as_ref().is_some_and(|(open, _)| open == loc) {
                        let (_, held) = self.equation.take().unwrap();
                        self.equation(held);
                    }
                }
            }
        }
    }

    /// Draws what there is of the open equation; the rest is on the next page.
    fn set_aside(&mut self) {
        if let Some((loc, held)) = self.equation.take() {
            self.equation(held);
            self.out.equation = Some(loc);
        }
    }

    /// An equation, all of it: a line of text if Word would set it as one, else a picture. Word draws a character's
    /// usual glyph, not the taller sum or bracket Typst took, and has no line to put a fraction on.
    fn equation(&mut self, held: Vec<Held>) {
        let line = one_line(&held);
        let mut said = line;
        let outer = self.parent;
        for held in held {
            match held {
                Held::Text { text, ts, clips, parent, mark } => {
                    self.parent = parent;
                    if line && mark {
                        self.mark(&text, ts);
                    } else if line {
                        self.text(&text, ts, &clips);
                    } else if let Some(bounds) = self.shown(ink(&text, ts), &clips).filter(|_| !text.text.trim().is_empty()) {
                        let span = text.glyphs.first().map_or(Span::detached(), |g| g.span.0);
                        if !std::mem::replace(&mut said, true) {
                            self.out.fallbacks.push((span, "an equation with more than a line of letters and signs"));
                        }
                        let item = wrap(FrameItem::Text(text), ts, &clips, parent);
                        self.objects.push(Object::Art { bounds, item });
                    }
                }
                Held::Shape { shape, ts, clips, parent } => {
                    self.parent = parent;
                    let item = wrap(FrameItem::Shape(shape.clone(), Span::detached()), ts, &clips, parent);
                    // (A line's own bounds are flat.)
                    let reach = shape.stroke.as_ref().map_or(0.0, |s| s.thickness.to_pt() / 2.0);
                    let b = shape.geometry.bbox(None);
                    let (min, max) = (b.min, b.max);
                    let b = (min.x.to_pt() - reach, min.y.to_pt() - reach, max.x.to_pt() + reach, max.y.to_pt() + reach);
                    if let Some(bounds) = self.shown(corners(b, ts), &clips) {
                        self.objects.push(Object::Art { bounds, item });
                    }
                }
            }
        }
        self.parent = outer;
    }

    /// The part of `b` that shows on the page through `clips`.
    fn shown(&self, b: Box4, clips: &[std::rc::Rc<Clip>]) -> Option<Box4> {
        let page = (0.0, 0.0, self.page.x.to_pt(), self.page.y.to_pt());
        let r = clips.iter().map(|c| c.bounds).chain([page]).fold(b, |a, c| {
            (a.0.max(c.0), a.1.max(c.1), a.2.min(c.2), a.3.min(c.3))
        });
        (r.2 - r.0 > 0.01 && r.3 - r.1 > 0.01).then_some(r)
    }

    /// Whether every clip leaves `b` whole.
    fn whole(&self, b: Box4, clips: &[std::rc::Rc<Clip>], slack: f64) -> bool {
        clips.iter().all(|c| {
            let inside = |x: f64, y: f64| {
                c.ts.invert().is_some_and(|inv| {
                    c.curve.contains(FillRule::NonZero, Point::new(Abs::pt(x), Abs::pt(y)).transform(inv))
                })
            };
            match c.rect {
                Some(r) => b.0 >= r.0 - slack && b.1 >= r.1 - slack && b.2 <= r.2 + slack && b.3 <= r.3 + slack,
                None => inside(b.0, b.1) && inside(b.2, b.1) && inside(b.0, b.3) && inside(b.2, b.3),
            }
        })
    }

    fn shape(&mut self, shape: &Shape, ts: Transform, clips: &[std::rc::Rc<Clip>]) {
        let curve = match &shape.geometry {
            Geometry::Line(to) => {
                let mut curve = Curve::new();
                curve.move_(Point::zero());
                curve.line(*to);
                curve
            }
            Geometry::Rect(size) => Curve::rect(*size),
            Geometry::Curve(curve) => curve.clone(),
        };
        let scale = ts.sx.get().hypot(ts.ky.get());
        let stroke = shape.stroke.as_ref().filter(|s| s.thickness.to_pt() * scale > 0.01);
        let reach = stroke.map_or(0.0, |s| s.thickness.to_pt() * scale / 2.0);
        let b = bounds(&curve, ts);
        let b = (b.0 - reach, b.1 - reach, b.2 + reach, b.3 + reach);
        let Some(shown) = self.shown(b, clips) else { return };
        let item = || wrap(FrameItem::Shape(shape.clone(), Span::detached()), ts, clips, self.parent);
        let solid = |p: &Paint| matches!(p, Paint::Solid(_));
        let fill = shape.fill.as_ref().filter(|_| !matches!(shape.geometry, Geometry::Line(_)));
        let plain = fill.is_none_or(solid) && stroke.is_none_or(|s| solid(&s.paint)) && even(ts);
        // A second contour cuts a hole by a rule Word doesn't have.
        let holes = curve.0.iter().filter(|i| matches!(i, CurveItem::Move(_))).count() > 1;
        if !plain || holes {
            let item = item();
            self.objects.push(Object::Art { bounds: shown, item });
            return;
        }
        if fill.is_none() && stroke.is_none() {
            return;
        }
        let flat = matches!(&shape.geometry, Geometry::Line(_)) && upright(ts);
        let json = if (is_rect(&curve) && upright(ts) && stroke.is_none()) || (flat && stroke.is_some_and(|s| s.dash.is_none())) {
            // A panel or a rule: what shows of it. A line's caps end it where its points are.
            let mut r = shown;
            if flat {
                let line = bounds(&curve, ts);
                if line.2 - line.0 > line.3 - line.1 {
                    (r.0, r.2) = (r.0.max(line.0), r.2.min(line.2));
                } else {
                    (r.1, r.3) = (r.1.max(line.1), r.3.min(line.3));
                }
            }
            let paint = if flat { stroke.map(|s| &s.paint) } else { fill };
            let rounded = clips.iter().any(|c| c.rect.is_none()) && !self.whole(b, clips, 0.1);
            if rounded {
                let item = item();
                self.objects.push(Object::Art { bounds: shown, item });
                return;
            }
            let mut m = place("shape", r);
            paint_into(&mut m, "fill", paint);
            Json::Object(m)
        } else {
            if !self.whole(b, clips, reach + 0.1) {
                let item = item();
                self.objects.push(Object::Art { bounds: shown, item });
                return;
            }
            let r = bounds(&curve, ts);
            let mut m = place("shape", r);
            paint_into(&mut m, "fill", fill);
            if let Some(s) = stroke {
                paint_into(&mut m, "stroke", Some(&s.paint));
                m.insert("strokeWidth".into(), json!(round(s.thickness.to_pt() * scale)));
                if let Some(style) = dash(s) {
                    m.insert("dash".into(), json!(style));
                }
            }
            if !(is_rect(&curve) && upright(ts)) {
                m.insert("path".into(), json!(path(&curve, ts, (r.0, r.1))));
            }
            Json::Object(m)
        };
        // (A thick line behind words is a highlight too.)
        let filled = fill.is_some() || flat && 2.0 * reach > 2.0;
        let item = item();
        self.objects.push(Object::Shape { json, bounds: shown, filled, item });
    }

    /// The line painted last, if only its own decorations (underlines, highlights) came after it.
    fn line_before(&mut self, size: f64) -> Option<&mut Line> {
        let inline = |o: &Object| matches!(o, Object::Shape { bounds, .. } if bounds.3 - bounds.1 <= INLINE * size);
        match self.objects.iter_mut().rev().find(|o| !inline(o)) {
            Some(Object::Line(line)) => Some(line),
            _ => None,
        }
    }

    /// A mark's room is its letter's; Word draws it with the letter.
    fn mark(&mut self, text: &TextItem, ts: Transform) {
        let font = self.out.fonts.get(&text.font);
        self.out.fonts.uses(font, text);
        if let Some(line) = self.line_before(text.size.to_pt() * ts.sx.get().hypot(ts.ky.get())) {
            let width = text.width().to_pt() * ts.sx.get().hypot(ts.ky.get());
            line.pieces.last_mut().unwrap().advance += width;
        }
    }

    fn text(&mut self, text: &TextItem, ts: Transform, clips: &[std::rc::Rc<Clip>]) {
        let size = text.size.to_pt();
        let b = ink(text, ts);
        let blank = text.text.trim().is_empty() || !b.0.is_finite();
        let tables = text.font.ttf().tables();
        let coloured = tables.colr.is_some() || tables.sbix.is_some() || tables.svg.is_some() || tables.cbdt.is_some();
        let solid = match &text.fill {
            Paint::Solid(c) => Some(hex(c)),
            _ => None,
        };
        let shown = if blank { None } else { self.shown(b, clips) };
        if !blank && shown.is_none() {
            return;
        }
        // (A hyphen hung past a clipped column's edge is not cut off.)
        let whole = blank || self.whole(b, clips, size * 0.25);
        let (Some((color, alpha)), true, true, false, None) = (solid, even(ts), whole, coloured, &text.stroke) else {
            if let Some(bounds) = shown {
                if text.text.chars().filter(|c| c.is_alphanumeric()).count() > 2 {
                    let span = text.glyphs.first().map_or(Span::detached(), |g| g.span.0);
                    if !self.out.fallbacks.iter().any(|(s, _)| *s == span) {
                        self.out.fallbacks.push((span, "text with a gradient, an outline or a part cut off"));
                    }
                }
                let item = wrap(FrameItem::Text(text.clone()), ts, clips, self.parent);
                self.objects.push(Object::Art { bounds, item });
            }
            return;
        };
        let theta = ts.ky.get().atan2(ts.sx.get());
        let scale = ts.sx.get().hypot(ts.ky.get());
        let (sin, cos) = theta.sin_cos();
        let (x, y) = (ts.tx.to_pt(), ts.ty.to_pt());
        let size = size * scale;
        // The space between letters the document asked for: what most glyphs are wider by than the font has them.
        let natural = |g: &typst::text::Glyph| text.font.x_advance(g.id).map_or(0.0, |a| a.get());
        let is_space = |g: &typst::text::Glyph| {
            text.text.get(g.range()).is_some_and(|s| !s.is_empty() && s.trim().is_empty())
        };
        let mut extra: Vec<f64> =
            text.glyphs.iter().filter(|g| !is_space(g) && g.x_advance.get() > 0.0).map(|g| g.x_advance.get() - natural(g)).collect();
        extra.sort_by(f64::total_cmp);
        let joined = text.text.chars().any(complex);
        let tracking = extra.get(extra.len() / 2).copied().filter(|t| t.abs() > 0.004 && !joined).unwrap_or(0.0) * size;
        let width = |g: &typst::text::Glyph| g.x_advance.at(text.size).to_pt() * scale;
        let word = |g: &typst::text::Glyph| if is_space(g) { natural(g) * size + tracking } else { width(g) };
        let trail = text.glyphs.iter().rev().take_while(|g| is_space(g)).count();
        // Read from the right, a run's words start at its last glyph and the space after them is at its first.
        let rtl = crate::text::run_dir(text) == Some(typst::layout::Dir::RTL);
        let read: Vec<_> = if rtl { text.glyphs.iter().rev().collect() } else { text.glyphs.iter().collect() };
        let after = read.iter().rev().take_while(|g| is_space(g)).count();
        let kept = &text.glyphs[..text.glyphs.len() - trail];
        let advance: f64 = text.glyphs.iter().map(width).sum();
        let face = text.font.ttf();
        let space = face.glyph_index(' ').and_then(|g| face.glyph_hor_advance(g)).map_or(0.25, |a| {
            a as f64 / face.units_per_em() as f64
        });
        let font = self.out.fonts.get(&text.font);
        self.out.fonts.uses(font, text);
        let piece = Piece {
            theta,
            u: x * cos + y * sin,
            v: y * cos - x * sin,
            ink: kept.iter().map(width).sum::<f64>() - tracking.max(0.0),
            advance,
            natural: read[..read.len() - after].iter().map(|g| word(g)).sum(),
            space: space * size + tracking,
            first_word: read.iter().take_while(|g| !is_space(g)).map(|g| width(g)).sum(),
            size,
            font,
            color,
            alpha,
            text: text.text.to_string(),
            tracking,
            rtl,
            lang: typst::text::Locale::new(text.lang, text.region).rfc_3066().to_string(),
            raise: 0.0,
            script: self.scripts.last().map(|s| s.1).filter(|s| crate::docx::font_script(text, s)),
            gap: 0.0,
            from: [text.glyphs.first(), text.glyphs.last()].map(|g| g.map_or((Span::detached(), 0), |g| g.span)),
            item: wrap(FrameItem::Text(text.clone()), ts, &[], self.parent),
            span: text.glyphs.first().map_or(Span::detached(), |g| g.span.0),
            z: self.objects.len(),
        };
        let par = self.par.map(|(loc, _)| loc);
        let inside = self.inside.last().copied();
        let justify = self.par.is_some_and(|(_, j)| j);
        // On the line before it, if it goes on where that ends.
        if let Some(line) = self.line_before(size) {
            let last = line.pieces.last().unwrap();
            let (gap, drop) = (piece.u - last.u - last.advance, piece.v - line.v);
            let near = gap > -0.3 * size && gap < 0.45 * size.max(line.size);
            let level = drop.abs() < 0.3;
            let script = !level && piece.size.min(line.size) < 0.85 * piece.size.max(line.size) && drop.abs() < 0.5 * line.size && gap.abs() < 0.2 * size;
            // Letters that step down as they join (a Ruqaa hand), a sign beside its letter.
            let stepped = !level && joined && piece.size == last.size && drop.abs() < 0.8 * size && gap.abs() < 0.2 * size;
            // (Beside it, but in the next cell, it is another line.)
            if (piece.theta - line.theta).abs() < 1e-3
                && line.inside == inside
                && line.par == par
                && near
                && (level || stepped || script && piece.size < line.size)
            {
                let mut piece = piece;
                piece.raise = if level || stepped { 0.0 } else { -drop };
                // A letter in parts of its own repeats its text in each.
                if joined && last.from[1] == piece.from[0] && !piece.from[0].0.is_detached() {
                    if piece.rtl {
                        let shared = overlap(&piece.text, &last.text);
                        piece.text.truncate(piece.text.len() - shared);
                    } else {
                        let shared = overlap(&last.text, &piece.text);
                        piece.text.drain(..shared);
                    }
                }
                // A gap that no space makes (`h(2pt)`, a box's inset): what is before it is that much wider.
                if gap.abs() > 0.1 && !blank {
                    let last = line.pieces.last_mut().unwrap();
                    last.advance += gap;
                    last.gap = gap;
                }
                line.size = line.size.max(piece.size);
                line.pieces.push(piece);
                return;
            }
        }
        if blank {
            return;
        }
        if let Some(par) = par {
            self.ends.insert(par, self.objects.len());
        }
        let z = self.objects.len();
        self.objects.push(Object::Line(Line { theta, v: piece.v, size, par, inside, justify, z, pieces: vec![piece] }));
    }
}

/// Where a text's ink is on the page.
fn ink(text: &TextItem, ts: Transform) -> Box4 {
    let ink = text.bbox();
    let reach = text.stroke.as_ref().map_or(0.0, |s| s.thickness.to_pt());
    let (x0, x1) = (ink.min.x.to_pt().min(ink.max.x.to_pt()), ink.min.x.to_pt().max(ink.max.x.to_pt()));
    let (y0, y1) = (ink.min.y.to_pt().min(ink.max.y.to_pt()), ink.min.y.to_pt().max(ink.max.y.to_pt()));
    corners((x0 - reach, y0 - reach, x1 + reach, y1 + reach), ts)
}

/// Whether an equation is letters and signs one after the other, as a line of text draws them: on one baseline but for
/// smaller scripts, each the glyph its font has for the character.
fn one_line(held: &[Held]) -> bool {
    let mut items = Vec::new();
    for h in held {
        let Held::Text { text, ts, .. } = h else { return false };
        if text.text.trim().is_empty() {
            continue;
        }
        let scale = ts.sx.get().hypot(ts.ky.get());
        let (sin, cos) = ts.ky.get().atan2(ts.sx.get()).sin_cos();
        let (x, y) = (ts.tx.to_pt(), ts.ty.to_pt());
        items.push((text, x * cos + y * sin, y * cos - x * sin, text.width().to_pt() * scale, text.size.to_pt() * scale));
    }
    let size = items.iter().map(|i| i.4).fold(0.0, f64::max);
    let Some(base) = items.iter().find(|i| i.4 > 0.9 * size).map(|i| i.2) else { return true };
    let usual = |text: &TextItem| {
        text.glyphs.iter().all(|g| {
            let mut chars = text.text.get(g.range()).unwrap_or_default().chars();
            matches!((chars.next(), chars.next()), (Some(c), None) if text.font.ttf().glyph_index(c).is_some_and(|i| i.0 == g.id))
        })
    };
    let mut end = f64::NEG_INFINITY;
    items.iter().all(|&(text, u, v, width, own)| {
        let after = u > end - 0.15 * size;
        end = u + width;
        after && if own > 0.9 * size { (v - base).abs() < 0.3 && usual(text) } else { (v - base).abs() < 0.5 * size }
    })
}

/// `item`, drawn at `ts` on the page through `clips`, as an item of the page, in a hard frame as big as its `parent` and
/// where that is, which a gradient spans.
fn wrap(item: FrameItem, ts: Transform, clips: &[std::rc::Rc<Clip>], parent: (Transform, Size)) -> FrameItem {
    let group = |item: FrameItem, transform: Transform, clip: Option<Curve>, hard: bool| {
        let mut frame = if hard { Frame::hard(parent.1) } else { Frame::soft(parent.1) };
        frame.push(Point::zero(), item);
        FrameItem::Group(GroupItem { frame, transform, clip, label: None, parent: None })
    };
    let (mut item, mut at, mut hard) = (item, ts, false);
    if let Some(inverse) = parent.0.invert() {
        item = group(item, inverse.pre_concat(at), None, false);
        (at, hard) = (parent.0, true);
    }
    for clip in clips.iter().rev() {
        let Some(inverse) = clip.ts.invert() else { continue };
        item = group(item, inverse.pre_concat(at), None, hard);
        item = group(item, Transform::identity(), Some(clip.curve.clone()), false);
        (at, hard) = (clip.ts, false);
    }
    group(item, at, None, hard)
}

// --- Lines into paragraphs into boxes -----------------------------------------------------------------------------

impl Line {
    fn left(&self) -> f64 {
        self.pieces.iter().map(|p| p.u).fold(f64::INFINITY, f64::min)
    }
    fn right(&self) -> f64 {
        let end = |p: &Piece| if p.text.trim().is_empty() { p.u } else { p.u + p.ink };
        self.pieces.iter().map(end).fold(f64::NEG_INFINITY, f64::max)
    }
    /// Its pieces as they are read: from the right in a right-to-left line.
    fn read(&self) -> Vec<&Piece> {
        let rtl = self.pieces.iter().map(|p| if p.rtl { p.ink } else { -p.ink }).sum::<f64>() > 0.0;
        if rtl { self.pieces.iter().rev().collect() } else { self.pieces.iter().collect() }
    }

    /// Its width as Word sets it.
    fn natural(&self) -> f64 {
        let n = self.pieces.len();
        self.read().into_iter().enumerate().map(|(i, p)| {
            // The spaces at the end of a piece count unless they end the line.
            let spaces = p.text.chars().rev().take_while(|c| *c == ' ').count() as f64;
            p.natural + if i + 1 < n { spaces * p.space + p.gap } else { 0.0 }
        }).sum()
    }
    fn first_word(&self) -> f64 {
        let mut width = 0.0;
        for p in self.read() {
            width += p.first_word;
            if p.text.contains(' ') {
                break;
            }
        }
        width
    }
    /// How far Typst may have hung its last mark past the edge (its `overhang`), or its first before it.
    fn hang(&self, end: bool) -> f64 {
        let c = |t: &str| if end { t.trim_end().chars().last() } else { t.chars().next() };
        let piece = if end { self.pieces.iter().rfind(|p| !p.text.trim().is_empty()) } else { self.pieces.first() };
        let hangs = piece.and_then(|p| c(&p.text)).is_some_and(|c| {
            matches!(c, '-' | '\u{ad}' | '–' | '—' | '.' | ',' | ':' | ';' | '،' | '۔')
        });
        if hangs { 0.28 * self.size } else { 0.0 }
    }
    fn chars(&self) -> usize {
        self.pieces.iter().map(|p| p.text.chars().count()).sum()
    }
    fn text(&self) -> String {
        self.read().into_iter().map(|p| p.text.as_str()).collect()
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Align {
    Start,
    Center,
    End,
    Justify,
}

/// Lines of one paragraph, set alike.
struct Block {
    lines: Vec<Line>,
    align: Align,
    rtl: bool,
    /// Its paragraph goes on in another box: its last line is a full one.
    open: bool,
    /// The column, its first line's indent aside.
    left: f64,
    right: f64,
    indent: f64,
    pitch: f64,
}

struct TextFrame {
    blocks: Vec<Block>,
    z: usize,
}

const SAME: f64 = 0.7;

/// Lines in reading order, as blocks, and those as the boxes they make.
fn frames(lines: Vec<Line>, ends: &HashMap<Location, usize>, covers: &[(usize, Box4)]) -> Vec<TextFrame> {
    let mut blocks: Vec<Block> = Vec::new();
    let mut open: Vec<Line> = Vec::new();
    for line in lines {
        if !open.is_empty() && !goes_on(&open, &line) {
            close(&mut blocks, std::mem::take(&mut open), ends);
        }
        open.push(line);
    }
    if !open.is_empty() {
        close(&mut blocks, open, ends);
    }
    let mut out: Vec<TextFrame> = Vec::new();
    for block in blocks {
        match out.last_mut() {
            Some(frame) if joins(frame, &block, covers) => frame.blocks.push(block),
            _ => out.push(TextFrame { z: block.lines[0].z, blocks: vec![block] }),
        }
    }
    out
}

/// Whether `line` is the next line of the paragraph `open` holds.
fn goes_on(open: &[Line], line: &Line) -> bool {
    let last = &open[open.len() - 1];
    let pitch = line.v - last.v;
    let alike = (last.theta - line.theta).abs() < 1e-3
        && last.par == line.par
        && (last.size - line.size).abs() < 0.12 * last.size
        && pitch > 0.98 * line.size
        && pitch < 2.4 * line.size;
    if !alike || (line.par.is_none() && (pitch > 1.5 * line.size || last.pieces[0].font != line.pieces[0].font)) {
        return false;
    }
    if open.len() > 1 && (pitch - (open[1].v - open[0].v)).abs() > 0.3 {
        return false;
    }
    let (left, right) = (|l: &Line| l.left(), |l: &Line| l.right());
    let near = |a: &Line, side: Side| match side {
        Side::Left => (left(a) - left(line)).abs() < SAME + a.hang(false).max(line.hang(false)),
        Side::Right => (right(a) - right(line)).abs() < SAME + a.hang(true).max(line.hang(true)),
        Side::Middle => (left(a) + right(a) - left(line) - right(line)).abs() < 2.0 * SAME,
    };
    let all = |side: Side, from: usize| open.len() > from && open[from..].iter().all(|l| near(l, side));
    // Set flush (the first line's indent aside), centred or flush right; right to left, the last line ends short.
    let indent = open.len() == 1 && (last.left() - line.left()).abs() < 5.0 * line.size && line.par.is_some();
    all(Side::Left, 0) || all(Side::Left, 1) || indent || all(Side::Right, 0) || all(Side::Right, 1) || all(Side::Middle, 0)
}

#[derive(Clone, Copy)]
enum Side {
    Left,
    Right,
    Middle,
}

fn close(blocks: &mut Vec<Block>, lines: Vec<Line>, ends: &HashMap<Location, usize>) {
    let rtl = lines.iter().flat_map(|l| &l.pieces).map(|p| if p.rtl { p.ink } else { -p.ink }).sum::<f64>() > 0.0;
    let n = lines.len();
    let last = &lines[n - 1];
    let open = last.par.is_some_and(|par| ends.get(&par).is_some_and(|&end| end != last.z));
    let far = (
        lines.iter().map(Line::left).fold(f64::INFINITY, f64::min),
        lines.iter().map(Line::right).fold(f64::NEG_INFINITY, f64::max),
    );
    // A column's edges are where most lines have them: some hang a comma past it.
    let median = |mut v: Vec<f64>, high: bool| {
        v.sort_by(f64::total_cmp);
        v[if high { v.len() / 2 } else { (v.len() - 1) / 2 }]
    };
    let full = if open || n == 1 { n } else { n - 1 };
    let (l0, r0) = if rtl { (0, 1.min(full - 1)) } else { (1.min(n - 1), 0) };
    let left = median(lines[l0..if rtl { full } else { n }].iter().map(Line::left).collect(), true);
    let right = median(lines[r0..if rtl { n } else { full }].iter().map(Line::right).collect(), false);
    // The lines whose edges say how it is set: not the first (indented) nor the last (short), if there are others.
    let flush = |f: &dyn Fn(&Line) -> f64, from: usize, to: usize, edge: f64| {
        lines[from.min(to)..to].iter().all(|l| {
            let d = f(l) - edge;
            d.abs() < SAME || (d > 0.0 && d < SAME + l.hang(true)) || (d < 0.0 && -d < SAME + l.hang(false))
        })
    };
    let (l, r) = (|l: &Line| l.left(), |l: &Line| l.right());
    let middle = (far.0 + far.1) / 2.0;
    let centred = n > 1 && flush(&|x: &Line| (l(x) + r(x)) / 2.0, 0, n, middle);
    let align = if last.justify && (n > 1 || open) && flush(&r, if rtl { 1 } else { 0 }, if rtl { n } else { full }, right)
        && flush(&l, if rtl { 0 } else { 1 }, if rtl { full } else { n }, left)
    {
        Align::Justify
    } else if n == 1 {
        Align::Start
    } else if centred && !flush(&l, 0, n, far.0) {
        Align::Center
    } else if flush(if rtl { &r } else { &l }, 1, n, if rtl { right } else { left }) {
        Align::Start
    } else if flush(if rtl { &l } else { &r }, 0, n, if rtl { left } else { right }) {
        Align::End
    } else if centred {
        Align::Center
    } else {
        // Nothing holds for all of it: line by line.
        for line in lines {
            close(blocks, vec![line], ends);
        }
        return;
    };
    let (left, right) = match (align, rtl) {
        (Align::Justify, _) => (left, right),
        (Align::Start, false) if n > 1 => (left, far.1),
        (Align::Start, true) if n > 1 => (far.0, right),
        _ => far,
    };
    let indent = match (align, rtl) {
        (Align::Center | Align::End, _) => 0.0,
        (_, false) if n > 1 => lines[0].left() - left,
        (_, true) if n > 1 => right - lines[0].right(),
        _ => 0.0,
    };
    let indent = if indent.abs() < SAME + lines[0].hang(rtl) { 0.0 } else { indent };
    let pitch = if n > 1 { (last.v - lines[0].v) / (n - 1) as f64 } else { 1.25 * last.size };
    blocks.push(Block { align, rtl, open, left, right, indent, pitch, lines });
}

/// Whether `block` goes on in `frame`: the next paragraph of its column.
fn joins(frame: &TextFrame, block: &Block, covers: &[(usize, Box4)]) -> bool {
    let above = &frame.blocks[frame.blocks.len() - 1];
    let (last, first) = (&above.lines[above.lines.len() - 1], &block.lines[0]);
    // In a paragraph's middle: its lines are set apart (beside a drop cap), so they are a box apart.
    if (last.theta - first.theta).abs() > 1e-3 || above.rtl != block.rtl || above.open {
        return false;
    }
    let gap = before(last, block);
    let edges = match (above.align, block.align) {
        (Align::Center, Align::Center) => ((above.left + above.right) - (block.left + block.right)).abs() < 2.0 * SAME,
        (Align::Center | Align::End, _) | (_, Align::Center | Align::End) => false,
        (a, b) => {
            let flush = |b: &Block| if b.rtl { b.right } else { b.left };
            // One line's indent can't be told from its column's edge: the paragraph above says where that is.
            let off = if block.rtl { flush(above) - flush(block) } else { flush(block) - flush(above) };
            let start = off.abs() < SAME || (block.lines.len() == 1 && above.lines.len() > 1 && off > 0.0 && off < 2.5 * first.size);
            let end = if block.rtl { (above.left - block.left).abs() } else { (above.right - block.right).abs() };
            start && (a != Align::Justify || b != Align::Justify || end < SAME)
        }
    };
    // A justified column's width is its own: nothing wider goes in.
    let column = frame.blocks.iter().chain([block]).find(|b| b.align == Align::Justify).map(|b| (b.left, b.right));
    if let Some((left, right)) = column {
        let fits = |b: &Block| b.left > left - 2.0 * SAME && b.right < right + 2.0 * SAME;
        if !frame.blocks.iter().chain([block]).all(fits) {
            return false;
        }
    }
    let area = area(block);
    // Something painted since the box began is under this text, and would cover the box if the text were in it. (Not
    // what is in a line: that goes under the box.)
    let covered = covers.iter().any(|(z, b)| {
        b.3 - b.1 > INLINE * first.size && *z > frame.z && *z < first.z && b.0 < area.2 && area.0 < b.2 && b.1 < area.3 && area.1 < b.3
    });
    edges && !covered && (-0.02..3.0 * first.size).contains(&gap)
}

/// The space Word needs between a line and a block for the block's first baseline to be where it is.
fn before(last: &Line, block: &Block) -> f64 {
    let first = &block.lines[0];
    first.v - last.v - (block.pitch - DESCENT * first.size) - DESCENT * last.size
}

/// Where a block is on the page, unrotated blocks exactly.
fn area(block: &Block) -> Box4 {
    let (first, last) = (&block.lines[0], &block.lines[block.lines.len() - 1]);
    let (top, bottom) = (first.v - first.size, last.v + 0.3 * last.size);
    let (sin, cos) = first.theta.sin_cos();
    let at = |u: f64, v: f64| (u * cos - v * sin, u * sin + v * cos);
    let c = [at(block.left, top), at(block.right, top), at(block.left, bottom), at(block.right, bottom)];
    let fold = |f: fn(f64, f64) -> f64, i: f64, g: &dyn Fn(&(f64, f64)) -> f64| c.iter().map(g).fold(i, f);
    (
        fold(f64::min, f64::INFINITY, &|p| p.0),
        fold(f64::min, f64::INFINITY, &|p| p.1),
        fold(f64::max, f64::NEG_INFINITY, &|p| p.0),
        fold(f64::max, f64::NEG_INFINITY, &|p| p.1),
    )
}

impl TextFrame {
    /// Turned, and a headline or a label: its place matters more than its being text.
    fn display(&self) -> bool {
        let line = &self.blocks[0].lines[0];
        let letters: usize = self.blocks.iter().flat_map(|b| &b.lines).map(Line::chars).sum();
        line.theta.abs() > 2e-3 && (line.size >= 13.0 || letters <= 16)
    }

    fn json(mut self, links: &[(Box4, String)]) -> Json {
        let theta = self.blocks[0].lines[0].theta;
        let rtl = self.blocks[0].rtl;
        let justified = self.blocks.iter().any(|b| b.align == Align::Justify);
        let align = self.blocks[0].align;
        let mut left = self.blocks.iter().map(|b| b.left).fold(f64::INFINITY, f64::min);
        let mut right = self.blocks.iter().map(|b| b.right).fold(f64::NEG_INFINITY, f64::max);
        let edge = if justified {
            // The column the full lines fill.
            let full = self.blocks.iter().find(|b| b.align == Align::Justify).unwrap();
            if rtl { full.right } else { full.left }
        } else if rtl {
            right
        } else {
            left
        };
        // Word's own measure of a line differs a little: ragged text has room for it, justified text a hair.
        let natural = self.blocks.iter().flat_map(|b| &b.lines).map(Line::natural).fold(0.0, f64::max);
        if justified {
            let column = self.blocks.iter().find(|b| b.align == Align::Justify).unwrap();
            (left, right) = (column.left, column.right);
            (left, right) = (left - if rtl { 0.3 } else { 0.0 }, right + if rtl { 0.0 } else { 0.3 });
        } else {
            let room = (natural - (right - left)).max(0.0) + 2.0 + 0.015 * natural;
            match (align, rtl) {
                (Align::Center, _) => (left, right) = (left - room, right + room),
                (Align::End, false) | (Align::Start | Align::Justify, true) => left -= room,
                _ => right += room,
            }
        }
        let width = right - left;

        let mut paragraphs = Vec::new();
        let (mut height, mut last): (f64, Option<Line>) = (0.0, None);
        let first = &self.blocks[0];
        let top = first.lines[0].v + DESCENT * first.lines[0].size - first.pitch;
        for block in &mut self.blocks {
            let gap = last.as_ref().map_or(0.0, |l| before(l, block).max(0.0));
            if block.lines.len() == 1 && justified {
                // Its indent, now that the column is known.
                block.indent = if rtl { edge - block.right } else { block.left - edge };
                if block.indent.abs() < SAME {
                    block.indent = 0.0;
                }
            }
            paragraphs.push(paragraph(block, width, gap, links));
            height += gap + block.pitch * block.lines.len() as f64;
            last = block.lines.pop();
        }
        height += 0.35 * last.map_or(0.0, |l| l.size) + 1.0;
        // A box turns around its middle.
        let (sin, cos) = theta.sin_cos();
        let (u, v) = (left + width / 2.0, top + height / 2.0);
        let (x, y) = (u * cos - v * sin - width / 2.0, u * sin + v * cos - height / 2.0);
        let mut m = place("text", (x, y, x + width, y + height));
        if theta.abs() > 1e-4 {
            m.insert("rotate".into(), json!(round(theta.to_degrees().rem_euclid(360.0))));
        }
        m.insert("paragraphs".into(), Json::Array(paragraphs));
        Json::Object(m)
    }
}

fn paragraph(block: &Block, width: f64, gap: f64, links: &[(Box4, String)]) -> Json {
    let mut runs: Vec<Map<String, Json>> = Vec::new();
    let n = block.lines.len();
    let justify = block.align == Align::Justify;
    for (i, line) in block.lines.iter().enumerate() {
        let room = width - if i == 0 { block.indent } else { 0.0 };
        let natural = line.natural();
        // Letters a hair closer where the words wouldn't fit as Word sets them (Typst narrowed the spaces).
        let joined = line.pieces.iter().any(|p| p.text.chars().any(complex));
        // (Shapers agree less about joined letters' widths.)
        let slack = if joined { 0.6 + 0.025 * natural } else { 0.6 };
        let over = if n > 1 || block.open { natural - room + slack } else { 0.0 };
        // Joined letters narrower instead.
        let narrower = if over > 0.0 && joined { (natural - over) / natural } else { 1.0 };
        let closer = if over > 0.0 && !joined { (over / line.chars().max(1) as f64 / 0.05).ceil() * 0.05 } else { 0.0 };
        let text = line.text();
        let hyphen = text.ends_with('\u{ad}');
        let ends = i + 1 == n;
        let mut hold = ends && block.open && justify;
        if !ends {
            let next = &block.lines[i + 1];
            let space = line.pieces.last().map_or(0.0, |p| p.space);
            let set = natural * narrower - closer * line.chars() as f64;
            let bare = set - if hyphen { line.pieces.last().map_or(0.0, |p| p.natural) } else { 0.0 };
            let taken = bare + if hyphen { 0.0 } else { space } + next.first_word();
            // Word breaks here on its own only after a space or a hyphen, and only if the next word doesn't fit.
            let breaks = hyphen || text.ends_with([' ', '-', '\u{2013}', '\u{2014}']) || cjk(text.chars().last());
            hold = !breaks || taken < room + 1.2;
        }
        let mut pieces: Vec<Piece> = line.pieces.clone();
        if block.rtl {
            logical(&mut pieces);
        }
        let count = pieces.len();
        for (k, piece) in pieces.iter().enumerate() {
            let mut text = piece.text.clone();
            if k + 1 == count && (hold || ends) {
                // A held line's hyphen is a letter: a soft one at a break isn't drawn.
                if text.ends_with('\u{ad}') {
                    text.pop();
                    text.push('-');
                }
                text.truncate(text.trim_end().len());
            }
            if text.is_empty() {
                continue;
            }
            let mut m = Map::new();
            m.insert("font".into(), json!(piece.font));
            let size = (piece.size * 2.0).round().max(2.0) / 2.0;
            m.insert("size".into(), json!(size));
            if piece.color != "000000" {
                m.insert("color".into(), json!(piece.color));
            }
            if piece.alpha < 0.995 {
                m.insert("alpha".into(), json!(round(piece.alpha)));
            }
            // Word's sizes are half points: the letters as wide as they were.
            let scale = piece.size / size * 100.0 * narrower;
            let scale = if narrower < 1.0 { scale.floor() } else { scale.round() };
            if scale != 100.0 {
                m.insert("scale".into(), json!(scale));
            }
            let tracking = piece.tracking - closer;
            if tracking.abs() >= 0.025 {
                m.insert("tracking".into(), json!(round(tracking)));
            }
            if piece.raise.abs() > 0.2 {
                m.insert("raise".into(), json!(round(piece.raise)));
            }
            if let Some(script) = piece.script {
                m.insert("script".into(), json!(script));
            }
            if piece.rtl {
                m.insert("rtl".into(), json!(true));
            }
            if piece.lang != "en" {
                m.insert("lang".into(), json!(piece.lang));
            }
            let (sin, cos) = piece.theta.sin_cos();
            let (u, v) = (piece.u + piece.ink / 2.0, piece.v - 0.3 * piece.size);
            let (x, y) = (u * cos - v * sin, u * sin + v * cos);
            if let Some((_, url)) = links.iter().find(|(b, _)| x > b.0 && x < b.2 && y > b.1 && y < b.3) {
                m.insert("link".into(), json!(url));
            }
            // The gap after it is its last letter's spacing. (Joined letters, and those read from the right, go without.)
            let gapped = piece.gap.abs() > 0.1 && k + 1 < count && !piece.rtl && !text.chars().any(complex);
            let tail = if gapped { text.pop() } else { None };
            if let Some(c) = tail {
                let mut wide = m.clone();
                wide.insert("tracking".into(), json!(round(tracking + piece.gap)));
                wide.insert("text".into(), json!(c.to_string()));
                if !text.is_empty() {
                    push(&mut runs, m, &text);
                }
                runs.push(wide);
                continue;
            }
            push(&mut runs, m, &text);
        }
        if hold {
            let mut m = Map::new();
            m.insert("break".into(), json!(true));
            runs.push(m);
        }
    }
    let mut m = Map::new();
    m.insert(
        "align".into(),
        json!(match block.align {
            Align::Start => "start",
            Align::Center => "center",
            Align::End => "end",
            Align::Justify => "justify",
        }),
    );
    if block.rtl {
        m.insert("rtl".into(), json!(true));
    }
    m.insert("pitch".into(), json!(round(block.pitch)));
    if gap > 0.02 {
        m.insert("before".into(), json!(round(gap)));
    }
    if block.indent != 0.0 {
        m.insert("firstLine".into(), json!(round(block.indent)));
    }
    m.insert("runs".into(), Json::Array(runs.into_iter().map(Json::Object).collect()));
    Json::Object(m)
}

/// `text` as a run set as `m` says, in the one before it if that is set alike.
fn push(runs: &mut Vec<Map<String, Json>>, mut m: Map<String, Json>, text: &str) {
    match runs.last_mut() {
        Some(last) if alike(last, &m) => {
            let joined = format!("{}{text}", last["text"].as_str().unwrap_or_default());
            last.insert("text".into(), json!(joined));
        }
        _ => {
            m.insert("text".into(), json!(text));
            runs.push(m);
        }
    }
}

/// Whether two runs differ in their text only.
fn alike(a: &Map<String, Json>, b: &Map<String, Json>) -> bool {
    a.contains_key("text") && a.iter().filter(|(k, _)| *k != "text").eq(b.iter())
}

/// A right-to-left line's pieces, laid out left to right, in the order they are read: from the right, runs of
/// left-to-right pieces (a number, a Latin name) as they are.
fn logical(pieces: &mut [Piece]) {
    pieces.reverse();
    let mut i = 0;
    while i < pieces.len() {
        let start = i;
        while i < pieces.len() && !pieces[i].rtl {
            i += 1;
        }
        pieces[start..i].reverse();
        i += 1;
    }
}

/// How many bytes `before` ends with that `after` starts with.
fn overlap(before: &str, after: &str) -> usize {
    after.char_indices().map(|(i, c)| i + c.len_utf8()).rev().find(|&n| before.ends_with(&after[..n])).unwrap_or(0)
}

/// Scripts whose letters join or stack: Hebrew to Sinhala, Thai to Myanmar, Khmer. Space between them breaks them.
fn complex(c: char) -> bool {
    matches!(c as u32, 0x590..=0xdff | 0xe00..=0x109f | 0x1780..=0x17ff)
}

fn cjk(c: Option<char>) -> bool {
    c.is_some_and(|c| matches!(c as u32, 0x2e80..=0x9fff | 0xac00..=0xd7af | 0xf900..=0xfaff | 0xff00..=0xffef))
}

// --- Fonts --------------------------------------------------------------------------------------------------------

/// The font instances runs use, each a static font Word can embed (statics.rs), subset to what the pages use.
#[derive(Default)]
struct Fonts {
    index: HashMap<u128, usize>,
    used: Vec<(FontInstance, Vec<u16>, std::collections::BTreeSet<char>)>,
}

impl Fonts {
    fn get(&mut self, font: &FontInstance) -> usize {
        let key = typst::utils::hash128(font);
        *self.index.entry(key).or_insert_with(|| {
            self.used.push((font.clone(), Vec::new(), Default::default()));
            self.used.len() - 1
        })
    }

    /// The glyphs and characters `text` needs of its font.
    fn uses(&mut self, i: usize, text: &TextItem) {
        let (_, glyphs, chars) = &mut self.used[i];
        glyphs.extend(text.glyphs.iter().map(|g| g.id));
        chars.extend(text.text.chars());
    }

    fn finish(self) -> (Json, Vec<Vec<u8>>) {
        let mut families: HashMap<(String, bool, bool), usize> = HashMap::new();
        let (mut meta, mut data) = (Vec::new(), Vec::new());
        for (font, glyphs, chars) in &self.used {
            let info = font.font().info();
            let weight = weight(font);
            let italic = info.variant.style != FontStyle::Normal;
            let named = match weight {
                0..=149 => " Thin",
                150..=249 => " XLight",
                250..=349 => " Light",
                350..=449 | 650..=749 => "",
                450..=549 => " Medium",
                550..=649 => " SemiBold",
                750..=849 => " XBold",
                _ => " Black",
            };
            let bold = (650..=749).contains(&weight);
            // 31 letters at most, as Windows has them. "E": the embedded one, not an installed one.
            let base: String = info.family.chars().take(18).collect();
            let family = format!("{}{named} E", base.trim_end());
            let k = families.entry((family.clone(), bold, italic)).or_insert(0);
            *k += 1;
            let name = if *k == 1 { family } else { format!("{family}{k}") };
            let style = statics::Style { family: &name, bold, italic };
            let bytes = statics::font(font.ttf(), &style).unwrap_or_default();
            let subset = crate::subset::subset(&bytes, 0, chars, glyphs);
            let small = subset.is_some();
            let bytes = subset.unwrap_or(bytes);
            let face = font.ttf();
            let nbsp = face.glyph_index(' ').and_then(|g| face.glyph_hor_advance(g)).map_or(0.25, |a| {
                a as f64 / face.units_per_em() as f64
            });
            meta.push(json!({ "name": name, "bold": bold, "italic": italic, "nbsp": nbsp, "subset": small }));
            data.push(bytes);
        }
        (Json::Array(meta), data)
    }
}

fn weight(font: &FontInstance) -> u16 {
    let varied = font.variations().0.iter().find(|(tag, _)| tag.to_string() == "wght").map(|(_, v)| v.0 as u16);
    varied.unwrap_or_else(|| font.font().info().variant.weight.to_number())
}

// --- Geometry -----------------------------------------------------------------------------------------------------

/// Turned, moved and sized alike both ways, not mirrored: what a box in Word can be.
fn even(ts: Transform) -> bool {
    let (a, b, c, d) = (ts.sx.get(), ts.ky.get(), ts.kx.get(), ts.sy.get());
    (a - d).abs() < 1e-3 && (b + c).abs() < 1e-3
}

fn upright(ts: Transform) -> bool {
    ts.kx.get().abs() < 1e-6 && ts.ky.get().abs() < 1e-6
}

fn corners(r: Box4, ts: Transform) -> Box4 {
    let at = |x: f64, y: f64| Point::new(Abs::pt(x), Abs::pt(y)).transform(ts);
    let c = [at(r.0, r.1), at(r.2, r.1), at(r.0, r.3), at(r.2, r.3)];
    c.iter().fold((f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY), |b, p| {
        (b.0.min(p.x.to_pt()), b.1.min(p.y.to_pt()), b.2.max(p.x.to_pt()), b.3.max(p.y.to_pt()))
    })
}

fn bounds(curve: &Curve, ts: Transform) -> Box4 {
    let b = curve.bbox(None);
    corners((b.min.x.to_pt(), b.min.y.to_pt(), b.max.x.to_pt(), b.max.y.to_pt()), ts)
}

/// Straight sides along the axes, four corners.
fn is_rect(curve: &Curve) -> bool {
    let b = curve.bbox(None);
    let near = |a: Abs, b: Abs| (a - b).to_pt().abs() < 0.01;
    let mut points = 0;
    curve.0.iter().all(|item| match item {
        CurveItem::Move(p) | CurveItem::Line(p) => {
            points += 1;
            (near(p.x, b.min.x) || near(p.x, b.max.x)) && (near(p.y, b.min.y) || near(p.y, b.max.y))
        }
        CurveItem::Cubic(..) => false,
        CurveItem::Close => true,
    }) && points >= 4
}

/// The curve on the page, from `origin`: `["M",x,y,"L",x,y,"C",x1,y1,x2,y2,x,y,"Z"]`.
fn path(curve: &Curve, ts: Transform, origin: (f64, f64)) -> Vec<Json> {
    let mut out = Vec::new();
    let mut push = |op: &str, points: &[Point]| {
        out.push(json!(op));
        for p in points {
            let p = p.transform(ts);
            out.push(json!(round(p.x.to_pt() - origin.0)));
            out.push(json!(round(p.y.to_pt() - origin.1)));
        }
    };
    if !matches!(curve.0.first(), Some(CurveItem::Move(_))) {
        push("M", &[Point::zero()]);
    }
    for item in &curve.0 {
        match item {
            CurveItem::Move(p) => push("M", &[*p]),
            CurveItem::Line(p) => push("L", &[*p]),
            CurveItem::Cubic(a, b, c) => push("C", &[*a, *b, *c]),
            CurveItem::Close => push("Z", &[]),
        }
    }
    out
}

fn dash(stroke: &FixedStroke) -> Option<&'static str> {
    let on = stroke.dash.as_ref()?.array.first()?.to_pt() / stroke.thickness.to_pt().max(0.01);
    Some(if on < 1.6 { "sysDot" } else if on < 3.6 { "sysDash" } else { "dash" })
}

fn hex(color: &typst::visualize::Color) -> (String, f64) {
    let c = color.to_rgb();
    let byte = |v: f32| (v.clamp(0.0, 1.0) * 255.0).round() as u8;
    (format!("{:02X}{:02X}{:02X}", byte(c.red), byte(c.green), byte(c.blue)), c.alpha as f64)
}

fn paint_into(m: &mut Map<String, Json>, key: &str, paint: Option<&Paint>) {
    if let Some(Paint::Solid(c)) = paint {
        let (hex, alpha) = hex(c);
        m.insert(key.into(), json!(hex));
        if alpha < 0.995 {
            m.insert(format!("{key}Alpha"), json!(round(alpha)));
        }
    }
}

fn place(kind: &str, r: Box4) -> Map<String, Json> {
    let mut m = Map::new();
    m.insert("type".into(), json!(kind));
    for (k, v) in [("x", r.0), ("y", r.1), ("width", r.2 - r.0), ("height", r.3 - r.1)] {
        m.insert(k.into(), json!(round(v)));
    }
    m
}

fn round(v: f64) -> f64 {
    (v * 1000.0).round() / 1000.0
}
