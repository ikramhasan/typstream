//! Subsets of the fonts a DOCX export embeds: the glyphs a document uses, kept at their glyph ids.
//!
//! Typst's PDF export subsets with the `subsetter` crate, which renumbers glyphs and writes only the tables a PDF reads
//! (no `cmap`, `GSUB`, `GPOS` or `MATH`). Word does more with a font than draw given glyphs: it maps characters through
//! `cmap` and shapes them again (ligatures, Arabic joining, Indic conjuncts, kerning), and lays equations out from the
//! `MATH` table. So this subset keeps every glyph id where it was and empties the outlines of the glyphs it leaves
//! out (zero-length `loca` entries, as fontTools' `--retain-gids` does): `GSUB`, `GPOS`, `GDEF`, `MATH`, `hmtx` and
//! `kern` stay valid unchanged. What it keeps:
//!
//! - the glyphs the laid-out text uses, and those of the characters the model's runs hold (Word shapes those again),
//!   of Basic Latin and Latin-1 (what list numbers, page numbers and most later typing need), and of the characters
//!   the writer adds (no-break space, zero-width space, word joiner) and Word's dotted circle;
//! - in a math font, the radical sign Word draws roots with, and its defaults for delimiters, n-ary operators,
//!   accents and group characters (the model spells out those it uses); only Basic Latin of the characters above;
//! - closed over every `GSUB` lookup (a glyph any substitution can make from kept ones), `MATH` variants and assembly
//!   parts, and composite glyphs' components.
//!
//! `cmap` is written again for the characters whose glyphs are kept, so a character typed later that the subset
//! hasn't falls back to another font instead of drawing nothing. Glyph names (`post` format 2) and device metrics
//! (`hdmx`) go; a signature (`DSIG`) would no longer hold. Fonts this can't subset come back as they are (`None`):
//! CFF outlines (Word embeds TrueType only, and typst-assets' CFF faces are converted at build time), variable fonts,
//! and fonts whose OS/2 `fsType` forbids subsetting.

use std::collections::BTreeSet;

use ttf_parser::gsub::SubstitutionSubtable;
use ttf_parser::{Face, GlyphId, Tag};

/// Characters every subset keeps: Basic Latin and Latin-1 (list and page numbers, roman numerals, and what a teacher
/// most likely types into the file later), the no-break space, zero-width space and word joiner the writer adds, and
/// the dotted circle Word draws a lone combining mark on.
fn always(c: u32) -> bool {
    (0x20..=0x7e).contains(&c)
        || (0xa0..=0xff).contains(&c)
        || matches!(c, 0x200b | 0x2060 | 0x25cc)
}

/// What Word draws equations' structures with that the model doesn't spell out: the radical sign, and the defaults of
/// delimiters, n-ary operators, accents and group characters (the writer names each one it uses, so these are for
/// equations typed into the file later).
const MATH_CHARS: &str = "√()∫\u{302}⏟";

/// A subset of `data`'s face `index` with the glyphs of `chars` and `glyphs` (see the module), or `None` when the font
/// can't be subset (it is embedded whole then).
pub fn subset(data: &[u8], index: u32, chars: &BTreeSet<char>, glyphs: &[u16]) -> Option<Vec<u8>> {
    let face = Face::parse(data, index).ok()?;
    let raw = face.raw_face();
    let table = |tag: &[u8; 4]| raw.table(Tag::from_bytes(tag));
    if !face.is_subsetting_allowed() || table(b"fvar").is_some() {
        return None;
    }
    let (glyf, loca, head) = (table(b"glyf")?, table(b"loca")?, table(b"head")?);
    let count = face.number_of_glyphs();
    let long = i16::from_be_bytes(head.get(50..52)?.try_into().ok()?) == 1;
    let offset = |g: u16| -> Option<usize> {
        let i = g as usize;
        Some(if long {
            u32::from_be_bytes(loca.get(i * 4..i * 4 + 4)?.try_into().ok()?) as usize
        } else {
            u16::from_be_bytes(loca.get(i * 2..i * 2 + 2)?.try_into().ok()?) as usize * 2
        })
    };
    let outline = |g: u16| -> Option<&[u8]> { glyf.get(offset(g)?..offset(g + 1)?) };

    // The characters the font maps, and which of them to keep.
    let mut map: Vec<(u32, u16)> = Vec::new();
    if let Some(cmap) = face.tables().cmap {
        for sub in cmap.subtables {
            if !sub.is_unicode() {
                continue;
            }
            sub.codepoints(|c| {
                if let Some(g) = sub.glyph_index(c) {
                    map.push((c, g.0));
                }
            });
        }
    }
    // The first subtable's glyph for a character mapped twice.
    map.sort_by_key(|&(c, _)| c);
    map.dedup_by_key(|&mut (c, _)| c);
    let glyph_of = |c: u32| {
        map.binary_search_by_key(&c, |&(c, _)| c)
            .ok()
            .map(|i| map[i].1)
    };
    if map.is_empty() {
        // A symbol font (a non-Unicode cmap): nothing to say which characters it draws.
        return None;
    }
    let math = face.tables().math;
    let mut keep = Keep::new(count);
    keep.insert(0);
    keep.extend(glyphs.iter().copied());
    // A kept character's canonical decomposition too: shapers split a precomposed letter, or a Bengali `ো`, into
    // it (`ে` `া`) before they substitute.
    let decomposed: Vec<u32> = chars
        .iter()
        .flat_map(|&c| {
            let mut parts = Vec::new();
            unicode_normalization::char::decompose_canonical(c, |p| parts.push(p as u32));
            parts
        })
        .collect();
    let wanted =
        chars
            .iter()
            .map(|&c| c as u32)
            .chain(decomposed)
            .chain(map.iter().map(|&(c, _)| c).filter(|&c| {
                always(c) && (math.is_none() || c < 0x80 || matches!(c, 0x200b | 0x2060))
            }))
            .chain(
                math.iter()
                    .flat_map(|_| MATH_CHARS.chars().map(|c| c as u32)),
            );
    keep.extend(wanted.filter_map(glyph_of));

    // Closed over the substitutions Word can make, math constructions and components, until nothing more comes in.
    let lookups: Vec<_> = face
        .tables()
        .gsub
        .map(|gsub| applied(&gsub))
        .unwrap_or_default();
    loop {
        let before = keep.len;
        for lookup in &lookups {
            for sub in lookup.subtables.into_iter::<SubstitutionSubtable>() {
                substitutes(&sub, &mut keep);
            }
        }
        if let Some(variants) = math.and_then(|m| m.variants) {
            for g in keep.glyphs() {
                for c in [
                    variants.vertical_constructions,
                    variants.horizontal_constructions,
                ] {
                    let Some(c) = c.get(GlyphId(g)) else { continue };
                    keep.extend(c.variants.into_iter().map(|v| v.variant_glyph.0));
                    if let Some(a) = c.assembly {
                        keep.extend(a.parts.into_iter().map(|p| p.glyph_id.0));
                    }
                }
            }
        }
        for g in keep.glyphs() {
            keep.extend(components(outline(g).unwrap_or_default()));
        }
        if keep.len == before {
            break;
        }
    }

    // glyf and loca (long offsets) with the kept outlines only.
    let mut new_glyf = Vec::new();
    let mut new_loca = Vec::with_capacity((count as usize + 1) * 4);
    for g in 0..count {
        new_loca.extend((new_glyf.len() as u32).to_be_bytes());
        if keep.has(g) {
            new_glyf.extend_from_slice(outline(g)?);
            new_glyf.resize(new_glyf.len().next_multiple_of(4), 0);
        }
    }
    new_loca.extend((new_glyf.len() as u32).to_be_bytes());
    let mut new_head = head.to_vec();
    new_head[50..52].copy_from_slice(&1i16.to_be_bytes());
    map.retain(|&(_, g)| keep.has(g));

    let mut tables: Vec<([u8; 4], Vec<u8>)> = Vec::new();
    for record in raw.table_records {
        let tag = record.tag.to_bytes();
        let data = match &tag {
            b"glyf" => std::mem::take(&mut new_glyf),
            b"loca" => std::mem::take(&mut new_loca),
            b"head" => std::mem::take(&mut new_head),
            // Format 4 lengths are 16-bit: a document with thousands of CJK characters keeps the font whole.
            b"cmap" => cmap(&map)?,
            // Glyph names: format 3 keeps the header and names none.
            b"post" => {
                let mut post = raw.table(record.tag)?.get(..32)?.to_vec();
                post[0..4].copy_from_slice(&0x0003_0000u32.to_be_bytes());
                post
            }
            b"hdmx" | b"DSIG" => continue,
            // Kerning pairs and advances of glyphs left out: emptied in place (zeros the deflate of the zip takes to
            // nearly nothing), the tables' structure as it was.
            b"GPOS" => gpos(raw.table(record.tag)?, &keep),
            b"kern" => kern(raw.table(record.tag)?, &keep),
            b"hmtx" => hmtx(raw.table(record.tag)?, table(b"hhea")?, &keep),
            _ => raw.table(record.tag)?.to_vec(),
        };
        tables.push((tag, data));
    }
    Some(sfnt(tables))
}

/// The glyphs kept so far, by id.
struct Keep {
    kept: Vec<bool>,
    len: usize,
}

impl Keep {
    fn new(count: u16) -> Self {
        Self {
            kept: vec![false; count as usize],
            len: 0,
        }
    }

    fn has(&self, g: u16) -> bool {
        self.kept.get(g as usize).copied().unwrap_or(false)
    }

    fn insert(&mut self, g: u16) {
        if let Some(k) = self.kept.get_mut(g as usize) {
            self.len += !*k as usize;
            *k = true;
        }
    }

    fn extend(&mut self, glyphs: impl IntoIterator<Item = u16>) {
        glyphs.into_iter().for_each(|g| self.insert(g));
    }

    fn glyphs(&self) -> Vec<u16> {
        (0..self.kept.len() as u16)
            .filter(|&g| self.kept[g as usize])
            .collect()
    }
}

/// Features Word applies only when a run asks (Word's ligature, number form and stylistic set options, which the
/// writer doesn't set beyond standard ligatures) or never: their glyphs are left out unless Typst drew them.
const OPTIONAL: &[&[u8; 4]] = &[
    b"aalt", b"c2pc", b"c2sc", b"case", b"cpsp", b"dlig", b"dnom", b"frac", b"hist", b"hlig",
    b"jalt", b"lnum", b"nalt", b"numr", b"onum", b"ordn", b"ornm", b"pcap", b"pnum", b"salt",
    b"sinf", b"smcp", b"subs", b"sups", b"swsh", b"titl", b"tnum", b"unic", b"zero",
];

/// The lookups Word may apply: every feature's but optional ones (stylistic sets `ssNN` and character variants
/// `cvNN` too), and the lookups their contextual ones call.
fn applied<'a>(
    gsub: &ttf_parser::opentype_layout::LayoutTable<'a>,
) -> Vec<ttf_parser::opentype_layout::Lookup<'a>> {
    use ttf_parser::opentype_layout::{ChainedContextLookup, ContextLookup, SequenceLookupRecord};
    let mut todo: Vec<u16> = Vec::new();
    for feature in gsub.features {
        let tag = feature.tag.to_bytes();
        let optional = OPTIONAL.contains(&&tag)
            || (tag.starts_with(b"ss") || tag.starts_with(b"cv")) && tag[2].is_ascii_digit();
        if !optional {
            todo.extend(feature.lookup_indices);
        }
    }
    let mut seen = vec![false; gsub.lookups.len() as usize];
    let mut out = Vec::new();
    while let Some(i) = todo.pop() {
        match seen.get_mut(i as usize) {
            Some(s) if !*s => *s = true,
            _ => continue,
        }
        let Some(lookup) = gsub.lookups.get(i) else {
            continue;
        };
        for sub in lookup.subtables.into_iter::<SubstitutionSubtable>() {
            let mut call = |records: ttf_parser::LazyArray16<SequenceLookupRecord>| {
                todo.extend(records.into_iter().map(|r| r.lookup_list_index));
            };
            match sub {
                SubstitutionSubtable::Context(
                    ContextLookup::Format1 { sets, .. } | ContextLookup::Format2 { sets, .. },
                ) => sets.into_iter().flatten().for_each(|r| call(r.lookups)),
                SubstitutionSubtable::Context(ContextLookup::Format3 { lookups, .. }) => {
                    call(lookups)
                }
                SubstitutionSubtable::ChainContext(
                    ChainedContextLookup::Format1 { sets, .. }
                    | ChainedContextLookup::Format2 { sets, .. },
                ) => sets.into_iter().flatten().for_each(|r| call(r.lookups)),
                SubstitutionSubtable::ChainContext(ChainedContextLookup::Format3 {
                    lookups,
                    ..
                }) => call(lookups),
                _ => {}
            }
        }
        out.push(lookup);
    }
    out
}

/// What a substitution can make of the glyphs in `keep`, added to them.
fn substitutes(sub: &SubstitutionSubtable, keep: &mut Keep) {
    use ttf_parser::gsub::SingleSubstitution;
    let cov = sub.coverage();
    let covered: Vec<(u16, u16)> = keep
        .glyphs()
        .into_iter()
        .filter_map(|g| Some((g, cov.get(GlyphId(g))?)))
        .collect();
    for (g, i) in covered {
        match sub {
            SubstitutionSubtable::Single(SingleSubstitution::Format1 { delta, .. }) => {
                keep.insert(g.wrapping_add(*delta as u16));
            }
            SubstitutionSubtable::Single(SingleSubstitution::Format2 { substitutes, .. }) => {
                keep.extend(substitutes.get(i).map(|g| g.0));
            }
            SubstitutionSubtable::Multiple(m) => {
                if let Some(s) = m.sequences.get(i) {
                    keep.extend(s.substitutes.into_iter().map(|g| g.0));
                }
            }
            SubstitutionSubtable::Alternate(a) => {
                if let Some(s) = a.alternate_sets.get(i) {
                    keep.extend(s.alternates.into_iter().map(|g| g.0));
                }
            }
            SubstitutionSubtable::Ligature(l) => {
                if let Some(set) = l.ligature_sets.get(i) {
                    for lig in set {
                        if lig.components.into_iter().all(|c| keep.has(c.0)) {
                            keep.insert(lig.glyph.0);
                        }
                    }
                }
            }
            SubstitutionSubtable::ReverseChainSingle(r) => {
                keep.extend(r.substitutes.get(i).map(|g| g.0));
            }
            // Contextual lookups substitute only through other lookups, which the closure runs on every glyph.
            SubstitutionSubtable::Context(_) | SubstitutionSubtable::ChainContext(_) => {}
        }
    }
}

fn u16_at(data: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_be_bytes(data.get(at..at + 2)?.try_into().ok()?))
}

fn u32_at(data: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_be_bytes(data.get(at..at + 4)?.try_into().ok()?))
}

/// The glyphs of a coverage table, in coverage index order.
fn coverage(data: &[u8], at: usize) -> Option<Vec<u16>> {
    let count = u16_at(data, at + 2)? as usize;
    let mut out = Vec::new();
    match u16_at(data, at)? {
        1 => (0..count).try_for_each(|i| Some(out.push(u16_at(data, at + 4 + 2 * i)?)))?,
        2 => (0..count).try_for_each(|i| {
            let r = at + 4 + 6 * i;
            out.extend(u16_at(data, r)?..=u16_at(data, r + 2)?);
            Some(())
        })?,
        _ => return None,
    }
    Some(out)
}

/// Bytes of a table to zero, unless something a kept glyph uses is there: subtables share anchors, pair sets and
/// arrays between lookups.
#[derive(Default)]
struct Prune {
    zero: Vec<std::ops::Range<usize>>,
    used: Vec<std::ops::Range<usize>>,
}

impl Prune {
    fn mark(&mut self, range: std::ops::Range<usize>, used: bool) {
        if used { &mut self.used } else { &mut self.zero }.push(range);
    }

    fn apply(self, out: &mut [u8]) {
        let mut used = vec![false; out.len()];
        for r in self.used {
            used.get_mut(r).map(|u| u.fill(true));
        }
        for r in self.zero {
            let end = r.end.min(out.len());
            for i in r.start..end {
                if !used[i] {
                    out[i] = 0;
                }
            }
        }
    }
}

/// `GPOS` with what only glyphs left out use emptied: kerning pairs (`PairPos`: a pair set no kept glyph starts is
/// emptied, the others keep the pairs whose second glyph is kept, sorted as they were; class pairs' rows and columns
/// no kept glyph has), and mark attachment records and anchors. Freed bytes are zeros; the rest stays as it is.
fn gpos(table: &[u8], keep: &Keep) -> Vec<u8> {
    let mut out = table.to_vec();
    let mut prune = Prune::default();
    if gpos_pairs(table, keep, &mut out, &mut prune).is_some() {
        prune.apply(&mut out);
    } else {
        out.copy_from_slice(table);
    }
    out
}

fn gpos_pairs(table: &[u8], keep: &Keep, out: &mut [u8], prune: &mut Prune) -> Option<()> {
    let lookups = u16_at(table, 8)? as usize;
    let mut done = BTreeSet::new();
    // Pair sets by where they are: their record size and whether a kept glyph starts one.
    let mut sets = std::collections::BTreeMap::new();
    for l in 0..u16_at(table, lookups)? as usize {
        let lookup = lookups + u16_at(table, lookups + 2 + 2 * l)? as usize;
        let kind = u16_at(table, lookup)?;
        for s in 0..u16_at(table, lookup + 4)? as usize {
            let mut sub = lookup + u16_at(table, lookup + 6 + 2 * s)? as usize;
            // Extension subtables hold the real one at a 32-bit offset.
            let kind = if kind == 9 {
                let real = u16_at(table, sub + 2)?;
                sub += u32_at(table, sub + 4)? as usize;
                real
            } else {
                kind
            };
            if !matches!(kind, 2 | 4 | 6) || !done.insert(sub) {
                continue;
            }
            if kind != 2 {
                marks(table, sub, keep, prune)?;
                continue;
            }
            if u16_at(table, sub)? == 2 {
                class_pairs(table, sub, keep, prune)?;
                continue;
            }
            let firsts = coverage(table, sub + u16_at(table, sub + 2)? as usize)?;
            let size = |format: u16| 2 * format.count_ones() as usize;
            let record = 2 + size(u16_at(table, sub + 4)?) + size(u16_at(table, sub + 6)?);
            for i in 0..u16_at(table, sub + 8)? as usize {
                let set = sub + u16_at(table, sub + 10 + 2 * i)? as usize;
                let first = firsts.get(i).copied().unwrap_or(0);
                let entry = sets.entry(set).or_insert((record, false));
                // Shared with another value format: its records can't be read one way, so it stays as it is.
                if entry.0 != record {
                    entry.0 = 0;
                }
                entry.1 |= keep.has(first);
            }
        }
    }
    // Pair sets are emptied once every subtable has said whether a kept glyph starts it: subtables share them.
    for (set, (record, used)) in sets {
        if record == 0 {
            continue;
        }
        let count = u16_at(table, set)? as usize;
        let records = table.get(set + 2..set + 2 + count * record)?;
        let kept: Vec<&[u8]> = records
            .chunks(record)
            .filter(|r| used && keep.has(u16::from_be_bytes([r[0], r[1]])))
            .collect();
        out[set..set + 2].copy_from_slice(&(kept.len() as u16).to_be_bytes());
        let at = set + 2;
        for (i, r) in kept.iter().enumerate() {
            out[at + i * record..at + (i + 1) * record].copy_from_slice(r);
        }
        prune.mark(set..at + kept.len() * record, true);
        prune.mark(at + kept.len() * record..at + count * record, false);
    }
    Some(())
}

/// Mark attachment to bases or other marks (`MarkBasePos`, `MarkMarkPos`) with the records of glyphs left out
/// emptied (NULL anchors) and the anchors only they used zeros.
fn marks(table: &[u8], sub: usize, keep: &Keep, prune: &mut Prune) -> Option<()> {
    let marks = coverage(table, sub + u16_at(table, sub + 2)? as usize)?;
    let bases = coverage(table, sub + u16_at(table, sub + 4)? as usize)?;
    let classes = u16_at(table, sub + 6)? as usize;
    let mark_array = sub + u16_at(table, sub + 8)? as usize;
    let base_array = sub + u16_at(table, sub + 10)? as usize;
    // Anchors by where they are: used by a kept glyph or not.
    let mut anchors = std::collections::BTreeMap::new();
    for (i, &g) in marks
        .iter()
        .enumerate()
        .take(u16_at(table, mark_array)? as usize)
    {
        let record = mark_array + 2 + 4 * i;
        let anchor = u16_at(table, record + 2)? as usize;
        if anchor != 0 {
            *anchors.entry(mark_array + anchor).or_insert(false) |= keep.has(g);
        }
        prune.mark(record..record + 4, keep.has(g));
    }
    for (i, &g) in bases
        .iter()
        .enumerate()
        .take(u16_at(table, base_array)? as usize)
    {
        let record = base_array + 2 + 2 * classes * i;
        for c in 0..classes {
            let anchor = u16_at(table, record + 2 * c)? as usize;
            if anchor != 0 {
                *anchors.entry(base_array + anchor).or_insert(false) |= keep.has(g);
            }
        }
        prune.mark(record..record + 2 * classes, keep.has(g));
    }
    for (at, used) in anchors {
        // Formats 1–3 are 6, 8 and 10 bytes (format 3's device tables stay).
        let len = match u16_at(table, at)? {
            1 => 6,
            2 => 8,
            3 => 10,
            _ => continue,
        };
        prune.mark(at..at + len, used);
    }
    Some(())
}

/// The classes of a class definition table that a kept glyph has (class 0 always: every glyph it doesn't list).
fn classes_kept(data: &[u8], at: usize, count: usize, keep: &Keep) -> Option<Vec<bool>> {
    let mut kept = vec![false; count];
    if let Some(k) = kept.first_mut() {
        *k = true;
    }
    let mut mark = |g: u16, class: u16| {
        if keep.has(g) {
            if let Some(k) = kept.get_mut(class as usize) {
                *k = true;
            }
        }
    };
    match u16_at(data, at)? {
        1 => {
            let start = u16_at(data, at + 2)?;
            for i in 0..u16_at(data, at + 4)? {
                mark(
                    start.wrapping_add(i),
                    u16_at(data, at + 6 + 2 * i as usize)?,
                );
            }
        }
        2 => {
            for i in 0..u16_at(data, at + 2)? as usize {
                let r = at + 4 + 6 * i;
                let class = u16_at(data, r + 4)?;
                (u16_at(data, r)?..=u16_at(data, r + 2)?).for_each(|g| mark(g, class));
            }
        }
        _ => return None,
    }
    Some(kept)
}

/// Class-based pair adjustments (`PairPos` format 2) with the rows and columns of classes no kept glyph has zeros:
/// no adjustment, which nothing kept looks up.
fn class_pairs(table: &[u8], sub: usize, keep: &Keep, prune: &mut Prune) -> Option<()> {
    let size = |format: u16| 2 * format.count_ones() as usize;
    let record = size(u16_at(table, sub + 4)?) + size(u16_at(table, sub + 6)?);
    let (count1, count2) = (
        u16_at(table, sub + 12)? as usize,
        u16_at(table, sub + 14)? as usize,
    );
    let rows = classes_kept(table, sub + u16_at(table, sub + 8)? as usize, count1, keep)?;
    let cols = classes_kept(table, sub + u16_at(table, sub + 10)? as usize, count2, keep)?;
    let matrix = sub + 16;
    table.get(matrix..matrix + count1 * count2 * record)?;
    for (c1, row) in rows.iter().enumerate() {
        for (c2, col) in cols.iter().enumerate() {
            let at = matrix + (c1 * count2 + c2) * record;
            prune.mark(at..at + record, row & col);
        }
    }
    Some(())
}

/// The `kern` table (Microsoft's, format 0 subtables) with the pairs of glyphs left out removed, the rest zeros.
fn kern(table: &[u8], keep: &Keep) -> Vec<u8> {
    let mut out = table.to_vec();
    let _ = (|| -> Option<()> {
        if u16_at(table, 0)? != 0 {
            return None;
        }
        let mut at = 4;
        for _ in 0..u16_at(table, 2)? {
            let length = u16_at(table, at + 2)? as usize;
            if u16_at(table, at + 4)? >> 8 == 0 {
                let n = u16_at(table, at + 6)? as usize;
                let pairs = table.get(at + 14..at + 14 + 6 * n)?;
                let kept: Vec<&[u8]> = pairs
                    .chunks(6)
                    .filter(|p| {
                        keep.has(u16::from_be_bytes([p[0], p[1]]))
                            && keep.has(u16::from_be_bytes([p[2], p[3]]))
                    })
                    .collect();
                let k = kept.len() as u16;
                let pow = if k == 0 {
                    0
                } else {
                    1u16 << (15 - k.leading_zeros())
                };
                for (i, w) in [
                    k,
                    pow * 6,
                    pow.max(1).trailing_zeros() as u16,
                    (k - pow) * 6,
                ]
                .iter()
                .enumerate()
                {
                    out[at + 6 + 2 * i..at + 8 + 2 * i].copy_from_slice(&w.to_be_bytes());
                }
                out[at + 14..at + 14 + 6 * n].fill(0);
                for (i, p) in kept.iter().enumerate() {
                    out[at + 14 + 6 * i..at + 20 + 6 * i].copy_from_slice(p);
                }
            }
            at += length;
        }
        Some(())
    })();
    out
}

/// `hmtx` with the metrics of glyphs left out zeros, but the last full record's advance, which the glyphs after it
/// take.
fn hmtx(table: &[u8], hhea: &[u8], keep: &Keep) -> Vec<u8> {
    let mut out = table.to_vec();
    let full = u16_at(hhea, 34).unwrap_or(0) as usize;
    for g in 0..keep.kept.len() {
        if keep.has(g as u16) {
            continue;
        }
        let range = match g {
            g if g + 1 == full => 4 * g + 2..4 * g + 4,
            g if g < full => 4 * g..4 * g + 4,
            g => 4 * full + 2 * (g - full)..4 * full + 2 * (g - full) + 2,
        };
        if let Some(bytes) = out.get_mut(range) {
            bytes.fill(0);
        }
    }
    out
}

/// The glyphs a composite outline is made of.
fn components(outline: &[u8]) -> Vec<u16> {
    let read = |at: usize| {
        outline
            .get(at..at + 2)
            .map(|b| u16::from_be_bytes([b[0], b[1]]))
    };
    let mut out = Vec::new();
    if outline.len() < 10 || i16::from_be_bytes([outline[0], outline[1]]) >= 0 {
        return out;
    }
    let mut at = 10;
    while let (Some(flags), Some(glyph)) = (read(at), read(at + 2)) {
        out.push(glyph);
        at += 4 + if flags & 0x0001 != 0 { 4 } else { 2 };
        at += match flags {
            f if f & 0x0008 != 0 => 2,
            f if f & 0x0040 != 0 => 4,
            f if f & 0x0080 != 0 => 8,
            _ => 0,
        };
        if flags & 0x0020 == 0 {
            break;
        }
    }
    out
}

/// A `cmap` with Unicode subtables for `map`: format 4 for the Basic Multilingual Plane, format 12 for every plane
/// when a character is past it.
fn cmap(map: &[(u32, u16)]) -> Option<Vec<u8>> {
    let bmp: Vec<(u32, u16)> = map.iter().copied().filter(|&(c, _)| c <= 0xffff).collect();
    let wide = map.iter().any(|&(c, _)| c > 0xffff);

    // Format 4: one segment per run of consecutive characters, with the deltas as glyph ids (idRangeOffset 0).
    let mut segments: Vec<(u16, u16, Vec<u16>)> = Vec::new();
    for &(c, g) in &bmp {
        match segments.last_mut() {
            Some((_, end, glyphs)) if *end as u32 + 1 == c => {
                *end = c as u16;
                glyphs.push(g);
            }
            _ => segments.push((c as u16, c as u16, vec![g])),
        }
    }
    // A segment whose glyphs aren't consecutive takes its glyph ids from glyphIdArray.
    let mut f4_tail: Vec<u16> = Vec::new();
    let seg_count = segments.len() + 1;
    let mut starts = Vec::new();
    let mut ends = Vec::new();
    let mut deltas = Vec::new();
    let mut ranges = Vec::new();
    for (k, (start, end, glyphs)) in segments.iter().enumerate() {
        starts.push(*start);
        ends.push(*end);
        let consecutive = glyphs.windows(2).all(|w| w[1] == w[0].wrapping_add(1));
        if consecutive {
            deltas.push(glyphs[0].wrapping_sub(*start));
            ranges.push(0);
        } else {
            deltas.push(0);
            // From this idRangeOffset word to the segment's first glyph id.
            ranges.push(((seg_count - k + f4_tail.len()) * 2) as u16);
            f4_tail.extend(glyphs);
        }
    }
    starts.push(0xffff);
    ends.push(0xffff);
    deltas.push(1);
    ranges.push(0);
    let len = 16 + seg_count * 8 + f4_tail.len() * 2;
    if len > 0xffff {
        return None;
    }
    let pow = 1u16 << (15 - (seg_count as u16).leading_zeros()).min(15);
    let mut f4 = Vec::new();
    let words = |v: &[u16], out: &mut Vec<u8>| v.iter().for_each(|w| out.extend(w.to_be_bytes()));
    words(
        &[
            4,
            len as u16,
            0,
            (seg_count * 2) as u16,
            pow * 2,
            pow.trailing_zeros() as u16,
            (seg_count as u16 - pow) * 2,
        ],
        &mut f4,
    );
    words(&ends, &mut f4);
    words(&[0], &mut f4);
    words(&starts, &mut f4);
    words(&deltas, &mut f4);
    words(&ranges, &mut f4);
    words(&f4_tail, &mut f4);

    // Format 12: groups of consecutive characters with consecutive glyphs.
    let mut groups: Vec<(u32, u32, u32)> = Vec::new();
    for &(c, g) in map {
        match groups.last_mut() {
            Some((start, end, glyph)) if *end + 1 == c && *glyph + (c - *start) == g as u32 => {
                *end = c
            }
            _ => groups.push((c, c, g as u32)),
        }
    }
    let mut f12 = Vec::new();
    f12.extend(12u16.to_be_bytes());
    f12.extend(0u16.to_be_bytes());
    f12.extend(((16 + groups.len() * 12) as u32).to_be_bytes());
    f12.extend(0u32.to_be_bytes());
    f12.extend((groups.len() as u32).to_be_bytes());
    for (s, e, g) in &groups {
        f12.extend(s.to_be_bytes());
        f12.extend(e.to_be_bytes());
        f12.extend(g.to_be_bytes());
    }

    // (platform, encoding, subtable): Unicode BMP and Windows BMP share format 4, full repertoire format 12.
    let mut records: Vec<(u16, u16, usize)> = vec![(0, 3, 0), (3, 1, 0)];
    if wide {
        records = vec![(0, 3, 0), (0, 4, 1), (3, 1, 0), (3, 10, 1)];
    }
    let mut out = Vec::new();
    out.extend(0u16.to_be_bytes());
    out.extend((records.len() as u16).to_be_bytes());
    let base = 4 + records.len() * 8;
    for (p, e, s) in &records {
        out.extend(p.to_be_bytes());
        out.extend(e.to_be_bytes());
        out.extend(((base + if *s == 0 { 0 } else { f4.len() }) as u32).to_be_bytes());
    }
    out.extend(f4);
    if wide {
        out.extend(f12);
    }
    Some(out)
}

/// A TrueType file of `tables`: the directory sorted by tag, tables 4-byte aligned, checksums, and `head`'s
/// checkSumAdjustment.
pub(crate) fn sfnt(mut tables: Vec<([u8; 4], Vec<u8>)>) -> Vec<u8> {
    tables.sort_by_key(|(tag, _)| *tag);
    let checksum = |data: &[u8]| -> u32 {
        data.chunks(4).fold(0u32, |sum, c| {
            let mut w = [0u8; 4];
            w[..c.len()].copy_from_slice(c);
            sum.wrapping_add(u32::from_be_bytes(w))
        })
    };
    let n = tables.len() as u16;
    let pow = 1u16 << (15 - n.leading_zeros()).min(15);
    let mut out = Vec::new();
    out.extend(0x0001_0000u32.to_be_bytes());
    for w in [n, pow * 16, pow.trailing_zeros() as u16, n * 16 - pow * 16] {
        out.extend(w.to_be_bytes());
    }
    let mut at = 12 + tables.len() * 16;
    let mut head_at = None;
    for (tag, data) in &mut tables {
        if tag == b"head" {
            data[8..12].fill(0);
            head_at = Some(at);
        }
        out.extend(*tag);
        out.extend(checksum(data).to_be_bytes());
        out.extend((at as u32).to_be_bytes());
        out.extend((data.len() as u32).to_be_bytes());
        at += data.len().next_multiple_of(4);
    }
    for (_, data) in &tables {
        out.extend(data);
        out.resize(out.len().next_multiple_of(4), 0);
    }
    if let Some(h) = head_at {
        let adjust = 0xb1b0_afbau32.wrapping_sub(checksum(&out));
        out[h + 8..h + 12].copy_from_slice(&adjust.to_be_bytes());
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn libertinus() -> Vec<u8> {
        std::fs::read(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/dist/fonts/LibertinusSerif-Regular.ttf"
        ))
        .expect("engine-wasm's dist/ (pnpm build)")
    }

    #[test]
    fn keeps_what_is_used_at_its_glyph_ids() {
        let data = libertinus();
        let full = Face::parse(&data, 0).unwrap();
        let chars: BTreeSet<char> = "Ŝtreamed fields ж".chars().collect();
        let out = subset(&data, 0, &chars, &[]).unwrap();
        let face = Face::parse(&out, 0).unwrap();
        assert_eq!(face.number_of_glyphs(), full.number_of_glyphs());
        assert!(
            out.len() * 5 < data.len(),
            "{} of {}",
            out.len(),
            data.len()
        );
        for c in "Ŝtreamed fieldsж7é".chars() {
            let g = face.glyph_index(c).unwrap_or_else(|| panic!("{c}"));
            assert_eq!(Some(g), full.glyph_index(c));
            assert_eq!(face.glyph_hor_advance(g), full.glyph_hor_advance(g));
            assert_eq!(
                face.glyph_bounding_box(g),
                full.glyph_bounding_box(g),
                "{c}"
            );
        }
        // The fi ligature GSUB makes of kept glyphs, but no small capitals (an optional feature).
        let glyph = |name: &str| {
            full.glyph_index_by_name(name)
                .unwrap_or_else(|| panic!("{name}"))
        };
        assert!(face.glyph_bounding_box(glyph("f_i")).is_some());
        assert!(face.glyph_bounding_box(glyph("a.sc")).is_none());
        // A character used nowhere: not mapped, so engines fall back.
        assert_eq!(face.glyph_index('Ж'), None);
        assert_eq!(face.glyph_index('Ω'), None);
    }

    #[test]
    fn cmap_past_the_bmp() {
        let map: [(u32, u16); 5] = [
            (0x41, 5),
            (0x42, 9),
            (0x43, 10),
            (0x1d465, 40),
            (0x1d466, 41),
        ];
        let table = cmap(&map).unwrap();
        let cmap = ttf_parser::cmap::Table::parse(&table).unwrap();
        for &(c, g) in &map {
            for sub in cmap.subtables {
                if c <= 0xffff
                    || matches!(sub.format, ttf_parser::cmap::Format::SegmentedCoverage(_))
                {
                    assert_eq!(sub.glyph_index(c), Some(GlyphId(g)), "{c:x}");
                }
            }
        }
        assert_eq!(
            cmap.subtables.into_iter().next().unwrap().glyph_index(0x44),
            None
        );
    }

    fn font(name: &str) -> Vec<u8> {
        std::fs::read(format!("{}/dist/fonts/{name}", env!("CARGO_MANIFEST_DIR")))
            .expect("engine-wasm's dist/")
    }

    /// A font outside the engine's (Liberation, the issue's repro: heavy mark attachment and kerning), where installed.
    #[test]
    fn system_fonts_shape_as_with_the_whole_font() {
        // Arch's and Ubuntu's places for it.
        let dirs = [
            "/usr/share/fonts/liberation",
            "/usr/share/fonts/truetype/liberation",
        ];
        let Some(data) = dirs
            .iter()
            .find_map(|d| std::fs::read(format!("{d}/LiberationSans-Regular.ttf")).ok())
        else {
            return;
        };
        let text = "AVATAR To Wa Ty «Va» q̃ n̈ ộ Ǻ affirmed — exposure 4,120";
        let chars: BTreeSet<char> = text.chars().collect();
        let used: Vec<u16> = shape(&data, text).iter().map(|g| g.0 as u16).collect();
        let out = subset(&data, 0, &chars, &used).unwrap();
        assert_eq!(shape(&out, text), shape(&data, text));
    }

    /// Glyphs and positions of `text` shaped with `data` as Word would (default features).
    fn shape(data: &[u8], text: &str) -> Vec<(u32, i32, i32, i32)> {
        let face = rustybuzz::Face::from_slice(data, 0).unwrap();
        let mut buffer = rustybuzz::UnicodeBuffer::new();
        buffer.push_str(text);
        let out = rustybuzz::shape(&face, &[], buffer);
        out.glyph_infos()
            .iter()
            .zip(out.glyph_positions())
            .map(|(i, p)| (i.glyph_id, p.x_advance, p.x_offset, p.y_offset))
            .collect()
    }

    /// Text shaped again with a subset made from its characters (what the model's runs hold) comes out as with the
    /// whole font: the same glyphs at the same places, each with its outline.
    fn reshapes(name: &str, text: &str) {
        let data = font(name);
        let chars: BTreeSet<char> = text.chars().collect();
        let used: Vec<u16> = shape(&data, text).iter().map(|g| g.0 as u16).collect();
        // Typst's glyphs come from its own shaping; Word's must too, from the characters alone.
        let out = subset(&data, 0, &chars, &used).unwrap();
        let alone = subset(&data, 0, &chars, &[]).unwrap();
        // GSUB and GPOS stay whole (Word shapes with them): most of an Indic font past its outlines.
        assert!(
            out.len() * 4 < data.len() * 3,
            "{name}: {} of {}",
            out.len(),
            data.len()
        );
        for sub in [&out, &alone] {
            let shaped = shape(sub, text);
            assert_eq!(shaped, shape(&data, text), "{name}");
            let (full, face) = (Face::parse(&data, 0).unwrap(), Face::parse(sub, 0).unwrap());
            for (g, ..) in shaped {
                let g = GlyphId(g as u16);
                assert_eq!(
                    face.glyph_bounding_box(g),
                    full.glyph_bounding_box(g),
                    "{name}: glyph {}",
                    g.0
                );
            }
        }
    }

    #[test]
    fn scripts_shape_as_with_the_whole_font() {
        reshapes(
            "NotoNaskhArabic-Regular.ttf",
            "السَّلامُ عَلَيْكُم، كيف حالك؟ ١٢٣ لا",
        );
        reshapes("NotoNaskhArabic-Bold.ttf", "الاختبار النهائي");
        reshapes("NotoSerifBengali-Regular.ttf", "আমি বাংলায় গান গাই। ক্ষ্ম স্ত্র র্ক");
        reshapes(
            "NotoSerifDevanagari-Regular.ttf",
            "नमस्ते दुनिया। क्षत्रिय श्रृंखला र्क द्ध",
        );
        // A kern from a pair set two lookups share (the nukta forms' lookup emptied it for the other).
        reshapes("NotoSerifDevanagari-Regular.ttf", "दु)");
        reshapes("NotoSerifDevanagari-Bold.ttf", "दु)");
        reshapes(
            "LibertinusSerif-Italic.ttf",
            "office affluent ffi fl “quoted” — 1/2",
        );
        reshapes("DejaVuSansMono.ttf", "fn main() { let x = 1 != 2; }");
        // Kerning (pairs and classes) and mark attachment of what's kept, the rest emptied.
        reshapes(
            "LibertinusSerif-Regular.ttf",
            "AVATAR To Wa Ty Yo «Va» L’Ŷ ẞ q̃ n̈ ộ",
        );
    }

    #[test]
    fn math_fonts_keep_what_equations_are_built_from() {
        let data = font("NewCMMath-Regular.ttf");
        let chars: BTreeSet<char> = "x𝑥2+∑∫(".chars().collect();
        let out = subset(&data, 0, &chars, &[]).unwrap();
        assert!(
            out.len() * 3 < data.len(),
            "{} of {}",
            out.len(),
            data.len()
        );
        let (full, face) = (
            Face::parse(&data, 0).unwrap(),
            Face::parse(&out, 0).unwrap(),
        );
        // Radicals and brackets Word draws though no run spells them, and their bigger variants and assembly parts.
        for c in ['√', '(', ')', '[', '}', '∑', '∫'] {
            let g = full.glyph_index(c).unwrap();
            assert_eq!(face.glyph_index(c), Some(g), "{c}");
            let variants = full.tables().math.unwrap().variants.unwrap();
            let construction = variants
                .vertical_constructions
                .get(g)
                .unwrap_or_else(|| panic!("{c}"));
            let parts = construction
                .assembly
                .map(|a| a.parts.into_iter().map(|p| p.glyph_id).collect::<Vec<_>>());
            for v in construction
                .variants
                .into_iter()
                .map(|v| v.variant_glyph)
                .chain(parts.into_iter().flatten())
            {
                assert_eq!(
                    face.glyph_bounding_box(v),
                    full.glyph_bounding_box(v),
                    "{c}: glyph {}",
                    v.0
                );
            }
        }
        // Script-size forms (ssty), which Word sets superscripts with.
        let two = full.glyph_index('2').unwrap();
        assert!(face.tables().math.is_some());
        assert!(face.glyph_bounding_box(two).is_some());
    }

    #[test]
    fn keeps_canonical_decompositions() {
        // `ো` alone: shapers split it into `ে` and `া` first, whose glyphs the subset needs then.
        let data = font("NotoSerifBengali-Bold.ttf");
        let full = Face::parse(&data, 0).unwrap();
        let text = "মোট";
        let chars: BTreeSet<char> = text.chars().collect();
        let out = subset(&data, 0, &chars, &[]).unwrap();
        let face = Face::parse(&out, 0).unwrap();
        for c in ['\u{9c7}', '\u{9be}'] {
            assert_eq!(face.glyph_index(c), full.glyph_index(c), "{c}");
            assert!(face.glyph_index(c).is_some(), "{c}");
        }
        assert_eq!(shape(&out, text), shape(&data, text));
        // A math font keeps the zero-width space the writer puts in its runs.
        let math = font("NewCMMath-Regular.ttf");
        let out = subset(&math, 0, &BTreeSet::new(), &[]).unwrap();
        assert!(Face::parse(&out, 0)
            .unwrap()
            .glyph_index('\u{200b}')
            .is_some());
    }

    #[test]
    fn leaves_whole_what_it_cannot_subset() {
        // CFF outlines: typst-assets' CFF faces are converted at build time; others are embedded as they are.
        let mut cff = font("LibertinusSerif-Regular.ttf");
        let at = cff.windows(4).position(|w| w == b"glyf").unwrap();
        cff[at..at + 4].copy_from_slice(b"CFF ");
        assert!(subset(&cff, 0, &BTreeSet::new(), &[]).is_none());
    }
}
