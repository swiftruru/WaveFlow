//! A few characters drawn in a face, as an SVG path.
//!
//! A font picker writes each family's name in the family itself. Loading
//! the face into the page for that costs the whole file, 10 to 20 MB for a
//! CJK font, and a webview keeps those bytes for as long as the page lives
//! (measured on WKWebView: removing the face gives nothing back, and
//! neither does a collection), so a list scrolled through would hold every
//! font on the machine. A name is a dozen glyphs. This reads those and
//! nothing else, and the page draws the path.
//!
//! Read here: TrueType outlines (`glyf`, simple and composite glyphs, a
//! variable font at its default instance) and CFF outlines (`CFF `, Type 2
//! charstrings, CID-keyed or not). There is no shaping: one glyph per
//! character, in the order written, each at its own advance, which is all
//! a name in Latin or CJK letters needs. A face that cannot draw the whole
//! text that way, for want of a glyph or of a format read here, gives
//! `None`, and the picker writes that name in its own font.
//!
//! The file is input like any other, as in the parent module: every offset
//! is checked before it is followed, what is read whole is capped, and a
//! glyph program is cut short by a budget rather than trusted to end.

use std::fmt::Write as _;
use std::io::{self, Read, Seek, SeekFrom};

use super::{be_u16, be_u32, face_offsets, read_directory, FontError, Table};

/// A preview is a name, not a paragraph.
pub const MAX_OUTLINE_CHARS: usize = 64;
/// The most the characters are set apart or drawn together, in
/// thousandths of an em.
pub const MAX_TRACKING: i32 = 1000;
/// The path of a name in a dense CJK face runs to a few tens of kilobytes.
const MAX_PATH_BYTES: usize = 256 * 1024;
/// A `cmap` table, read whole. The largest in the wild are under 1 MiB.
const MAX_CMAP: u32 = 4 * 1024 * 1024;
/// A `CFF ` table, read whole: the glyph programs call into each other
/// all over it. A CJK face's is 10 to 20 MiB.
const MAX_CFF: u32 = 64 * 1024 * 1024;
/// One glyph's record in `glyf`.
const MAX_GLYPH_BYTES: u32 = 512 * 1024;
const MAX_POINTS: usize = 16 * 1024;
/// How deep a composite glyph may nest, and how many parts a text's
/// glyphs may add up to.
const MAX_COMPOSITE_DEPTH: u8 = 6;
const MAX_COMPONENTS: u32 = 256;
/// Type 2 allows 48 operands and 10 nested calls. A little slack on the
/// first: some fonts are built by tools that do not count.
const MAX_STACK: usize = 96;
const MAX_SUBR_DEPTH: u8 = 10;
/// Operators and operands a text's glyph programs may add up to.
const MAX_OPS: u32 = 200_000;
/// Font dictionaries in a CID-keyed face.
const MAX_FONT_DICTS: usize = 256;

const TAG_HEAD: u32 = u32::from_be_bytes(*b"head");
const TAG_HHEA: u32 = u32::from_be_bytes(*b"hhea");
const TAG_MAXP: u32 = u32::from_be_bytes(*b"maxp");
const TAG_CMAP: u32 = u32::from_be_bytes(*b"cmap");
const TAG_HMTX: u32 = u32::from_be_bytes(*b"hmtx");
const TAG_LOCA: u32 = u32::from_be_bytes(*b"loca");
const TAG_GLYF: u32 = u32::from_be_bytes(*b"glyf");
const TAG_CFF: u32 = u32::from_be_bytes(*b"CFF ");

/// A text drawn in a face.
#[derive(Debug, Clone, PartialEq)]
pub struct TextOutline {
    /// SVG path data in the font's units: x runs from 0 to `advance`, the
    /// baseline is y = 0 and y grows downwards, as in SVG.
    pub path: String,
    /// The width of the text, in the font's units.
    pub advance: u32,
    /// The font's units to one em.
    pub units_per_em: u16,
}

/// Why a drawing stopped: the file could not be read, or it holds
/// something this module does not draw.
enum Stop {
    Io(io::Error),
    Cannot,
}

impl From<io::Error> for Stop {
    fn from(err: io::Error) -> Self {
        Stop::Io(err)
    }
}

type Draw<T> = Result<T, Stop>;

fn need<T>(value: Option<T>) -> Draw<T> {
    value.ok_or(Stop::Cannot)
}

/// `text` drawn in face `index` of the font in `reader`, or `None` when
/// the face cannot draw all of it.
pub fn outline_text<R: Read + Seek>(
    reader: &mut R,
    index: u32,
    text: &str,
) -> Result<Option<TextOutline>, FontError> {
    outline_text_tracked(reader, index, text, 0)
}

/// [`outline_text`] with the characters set apart: `tracking` is what is
/// added after each one, in thousandths of an em, as CSS `letter-spacing`
/// adds it. Kept within [`MAX_TRACKING`] either way.
pub fn outline_text_tracked<R: Read + Seek>(
    reader: &mut R,
    index: u32,
    text: &str,
    tracking: i32,
) -> Result<Option<TextOutline>, FontError> {
    let file_len = reader.seek(SeekFrom::End(0))?;
    let offsets = face_offsets(reader, file_len)?;
    let offset = *offsets
        .get(index as usize)
        .ok_or(FontError::NoSuchFace(index))?;
    let tables = read_directory(reader, offset, file_len)?;
    let tracking = tracking.clamp(-MAX_TRACKING, MAX_TRACKING);
    match draw(reader, &tables, text, tracking) {
        Ok(outline) => Ok(Some(outline)),
        Err(Stop::Cannot) => Ok(None),
        Err(Stop::Io(err)) => Err(FontError::Io(err)),
    }
}

/// For each of `samples`, whether the face whose tables are `tables` has
/// a glyph for every character of it. All `false` for a face whose
/// character map cannot be read.
pub(super) fn covers<R: Read + Seek>(
    reader: &mut R,
    tables: &[Table],
    samples: &[&str],
) -> io::Result<Vec<bool>> {
    let read = |reader: &mut R| -> Draw<Vec<bool>> {
        let table = need(tables.iter().find(|table| table.tag == TAG_CMAP))?;
        if table.length > MAX_CMAP {
            return Err(Stop::Cannot);
        }
        let cmap = read_exact_at(reader, table, 0, table.length as usize)?;
        let mapping = need(Mapping::choose(&cmap))?;
        Ok(samples
            .iter()
            .map(|sample| {
                sample
                    .chars()
                    .all(|ch| mapping.glyph(&cmap, ch).is_some_and(|glyph| glyph != 0))
            })
            .collect())
    };
    match read(reader) {
        Ok(found) => Ok(found),
        Err(Stop::Cannot) => Ok(vec![false; samples.len()]),
        Err(Stop::Io(err)) => Err(err),
    }
}

fn draw<R: Read + Seek>(
    reader: &mut R,
    tables: &[Table],
    text: &str,
    tracking: i32,
) -> Draw<TextOutline> {
    let chars: Vec<char> = text.chars().collect();
    if chars.is_empty() || chars.len() > MAX_OUTLINE_CHARS {
        return Err(Stop::Cannot);
    }
    let find = |tag: u32| need(tables.iter().find(|table| table.tag == tag));

    let head = read_exact_at(reader, find(TAG_HEAD)?, 0, 54)?;
    let units_per_em = be_u16(&head, 18);
    if !(16..=16384).contains(&units_per_em) {
        return Err(Stop::Cannot);
    }
    let long_loca = match be_u16(&head, 50) {
        0 => false,
        1 => true,
        _ => return Err(Stop::Cannot),
    };
    let hhea = read_exact_at(reader, find(TAG_HHEA)?, 0, 36)?;
    let long_metrics = be_u16(&hhea, 34);
    let maxp = read_exact_at(reader, find(TAG_MAXP)?, 0, 6)?;
    let glyph_count = be_u16(&maxp, 4);
    if long_metrics == 0 || glyph_count == 0 {
        return Err(Stop::Cannot);
    }

    let cmap_table = find(TAG_CMAP)?;
    if cmap_table.length > MAX_CMAP {
        return Err(Stop::Cannot);
    }
    let cmap = read_exact_at(reader, cmap_table, 0, cmap_table.length as usize)?;
    let mapping = need(Mapping::choose(&cmap))?;

    // What to draw, and where: a glyph, or a gap for a space the face has
    // no glyph for.
    let hmtx = find(TAG_HMTX)?;
    let mut placed = Vec::with_capacity(chars.len());
    let mut advance = 0u32;
    // Rounded to a unit: the pen is in whole units too.
    let gap = (i64::from(tracking) * i64::from(units_per_em) + 500).div_euclid(1000);
    for ch in chars {
        let glyph = mapping.glyph(&cmap, ch).filter(|glyph| *glyph != 0);
        let width = match glyph {
            Some(glyph) if glyph < glyph_count => {
                placed.push((glyph, advance));
                let metric = u32::from(glyph.min(long_metrics - 1)) * 4;
                let width = read_exact_at(reader, hmtx, metric, 2)?;
                u32::from(be_u16(&width, 0))
            }
            None if ch == ' ' => u32::from(units_per_em) / 4,
            _ => return Err(Stop::Cannot),
        };
        // A character never ends before it starts, however tight.
        let next = (i64::from(advance) + i64::from(width) + gap).max(i64::from(advance));
        advance = u32::try_from(next).map_err(|_| Stop::Cannot)?;
    }

    let mut pen = Pen::default();
    if let (Ok(loca), Ok(glyf)) = (find(TAG_LOCA), find(TAG_GLYF)) {
        let mut source = Glyf {
            reader,
            loca,
            glyf,
            long_loca,
            glyph_count,
            components: 0,
        };
        for (glyph, x) in placed {
            let place = Affine::shift(x as f32, 0.0);
            source.outline(glyph, place, 0, &mut pen)?;
        }
    } else {
        let table = find(TAG_CFF)?;
        if table.length > MAX_CFF {
            return Err(Stop::Cannot);
        }
        let data = read_exact_at(reader, table, 0, table.length as usize)?;
        let cff = Cff::parse(&data)?;
        let mut ops = 0u32;
        for (glyph, x) in placed {
            cff.outline(glyph, x as f32, &mut ops, &mut pen)?;
        }
    }

    Ok(TextOutline {
        path: pen.path,
        advance,
        units_per_em,
    })
}

/// `length` bytes of `table` from `at`, refused when they are not all
/// inside it.
fn read_exact_at<R: Read + Seek>(
    reader: &mut R,
    table: &Table,
    at: u32,
    length: usize,
) -> Draw<Vec<u8>> {
    let end = u64::from(at) + length as u64;
    if end > u64::from(table.length) {
        return Err(Stop::Cannot);
    }
    let mut bytes = vec![0u8; length];
    reader.seek(SeekFrom::Start(u64::from(table.offset) + u64::from(at)))?;
    reader.read_exact(&mut bytes)?;
    Ok(bytes)
}

/// Bytes read in order, every read checked against the end.
struct Bytes<'a> {
    data: &'a [u8],
    at: usize,
}

impl<'a> Bytes<'a> {
    fn new(data: &'a [u8], at: usize) -> Self {
        Self { data, at }
    }

    fn done(&self) -> bool {
        self.at >= self.data.len()
    }

    fn take(&mut self, length: usize) -> Draw<&'a [u8]> {
        let end = need(self.at.checked_add(length))?;
        let slice = need(self.data.get(self.at..end))?;
        self.at = end;
        Ok(slice)
    }

    fn u8(&mut self) -> Draw<u8> {
        Ok(self.take(1)?[0])
    }

    fn u16(&mut self) -> Draw<u16> {
        Ok(be_u16(self.take(2)?, 0))
    }

    fn i16(&mut self) -> Draw<i16> {
        Ok(self.u16()? as i16)
    }

    fn i32(&mut self) -> Draw<i32> {
        Ok(be_u32(self.take(4)?, 0) as i32)
    }

    /// A 2.14 fixed-point number, as a composite glyph scales by.
    fn f2dot14(&mut self) -> Draw<f32> {
        Ok(f32::from(self.i16()?) / 16384.0)
    }
}

fn u16_at(data: &[u8], at: usize) -> Option<u16> {
    Some(be_u16(data.get(at..at.checked_add(2)?)?, 0))
}

fn u32_at(data: &[u8], at: usize) -> Option<u32> {
    Some(be_u32(data.get(at..at.checked_add(4)?)?, 0))
}

// ── Characters to glyphs ─────────────────────────────────────────────

/// The `cmap` subtable to look characters up in.
enum Mapping {
    /// Format 4, the Basic Multilingual Plane in segments.
    Segments(usize),
    /// Format 12, any character in groups.
    Groups(usize),
}

impl Mapping {
    /// The best Unicode subtable of `cmap`: one that covers every plane
    /// before one that stops at U+FFFF. A symbol encoding is not taken,
    /// since its codes are not characters.
    fn choose(cmap: &[u8]) -> Option<Self> {
        let count = usize::from(u16_at(cmap, 2)?);
        let mut best: Option<(u8, Self)> = None;
        for record in 0..count {
            let at = 4 + record * 8;
            let platform = u16_at(cmap, at)?;
            let encoding = u16_at(cmap, at + 2)?;
            let offset = u32_at(cmap, at + 4)? as usize;
            let format = u16_at(cmap, offset)?;
            let candidate = match (platform, encoding, format) {
                // The Unicode platform's encodings differ in which
                // version they were named after, not in what they hold.
                (3, 10, 12) | (0, _, 12) => (2, Self::Groups(offset)),
                (3, 1, 4) | (0, _, 4) => (1, Self::Segments(offset)),
                _ => continue,
            };
            if best.as_ref().map_or(true, |(rank, _)| candidate.0 > *rank) {
                best = Some(candidate);
            }
        }
        best.map(|(_, mapping)| mapping)
    }

    fn glyph(&self, cmap: &[u8], ch: char) -> Option<u16> {
        let code = u32::from(ch);
        match *self {
            Self::Groups(at) => {
                let groups = u32_at(cmap, at + 12)? as usize;
                // Sorted by start: the last group that starts at or
                // before the character is the only one that can hold it.
                let (mut low, mut high) = (0usize, groups);
                while low < high {
                    let middle = low + (high - low) / 2;
                    let start = u32_at(
                        cmap,
                        at.checked_add(16)?.checked_add(middle.checked_mul(12)?)?,
                    )?;
                    if start <= code {
                        low = middle + 1;
                    } else {
                        high = middle;
                    }
                }
                let group = at + 16 + low.checked_sub(1)? * 12;
                let start = u32_at(cmap, group)?;
                let end = u32_at(cmap, group + 4)?;
                let first = u32_at(cmap, group + 8)?;
                if code > end {
                    return None;
                }
                u16::try_from(first.checked_add(code - start)?).ok()
            }
            Self::Segments(at) => {
                let code = u16::try_from(code).ok()?;
                let segments = usize::from(u16_at(cmap, at + 6)? / 2);
                let ends = at + 14;
                let starts = ends + segments * 2 + 2;
                let deltas = starts + segments * 2;
                let ranges = deltas + segments * 2;
                // Sorted by end: the first segment that ends at or after
                // the character.
                let (mut low, mut high) = (0usize, segments);
                while low < high {
                    let middle = low + (high - low) / 2;
                    if u16_at(cmap, ends + middle * 2)? < code {
                        low = middle + 1;
                    } else {
                        high = middle;
                    }
                }
                if low == segments {
                    return None;
                }
                let start = u16_at(cmap, starts + low * 2)?;
                if code < start {
                    return None;
                }
                let delta = u16_at(cmap, deltas + low * 2)?;
                let range_at = ranges + low * 2;
                let range = usize::from(u16_at(cmap, range_at)?);
                if range == 0 {
                    return Some(code.wrapping_add(delta));
                }
                // The offset is counted from the place it is stored at.
                let glyph = u16_at(cmap, range_at + range + usize::from(code - start) * 2)?;
                (glyph != 0).then(|| glyph.wrapping_add(delta))
            }
        }
    }
}

// ── The path ─────────────────────────────────────────────────────────

/// Where a glyph's points land in the text: `x' = a·x + c·y + e`,
/// `y' = b·x + d·y + f`.
#[derive(Clone, Copy)]
struct Affine {
    a: f32,
    b: f32,
    c: f32,
    d: f32,
    e: f32,
    f: f32,
}

impl Affine {
    fn shift(x: f32, y: f32) -> Self {
        Self {
            a: 1.0,
            b: 0.0,
            c: 0.0,
            d: 1.0,
            e: x,
            f: y,
        }
    }

    fn apply(&self, x: f32, y: f32) -> (f32, f32) {
        (
            self.a * x + self.c * y + self.e,
            self.b * x + self.d * y + self.f,
        )
    }

    /// `inner` first, then this one.
    fn after(&self, inner: &Affine) -> Affine {
        let (e, f) = self.apply(inner.e, inner.f);
        Affine {
            a: self.a * inner.a + self.c * inner.b,
            b: self.b * inner.a + self.d * inner.b,
            c: self.a * inner.c + self.c * inner.d,
            d: self.b * inner.c + self.d * inner.d,
            e,
            f,
        }
    }
}

/// The path being written. Points arrive in the font's own sense, y up,
/// and are written y down.
#[derive(Default)]
struct Pen {
    path: String,
}

impl Pen {
    fn command(&mut self, letter: char, points: &[(f32, f32)]) -> Draw<()> {
        self.path.push(letter);
        for (index, (x, y)) in points.iter().enumerate() {
            // Whole units: a glyph is a thousand or two across.
            let (x, y) = (x.round(), -y.round());
            if !(x.abs() < 1.0e6 && y.abs() < 1.0e6) {
                return Err(Stop::Cannot);
            }
            if index > 0 {
                self.path.push(' ');
            }
            // Writing to a `String` cannot fail.
            let _ = write!(self.path, "{} {}", x as i32, y as i32);
        }
        if self.path.len() > MAX_PATH_BYTES {
            return Err(Stop::Cannot);
        }
        Ok(())
    }

    fn move_to(&mut self, to: (f32, f32)) -> Draw<()> {
        self.command('M', &[to])
    }

    fn line_to(&mut self, to: (f32, f32)) -> Draw<()> {
        self.command('L', &[to])
    }

    fn quad_to(&mut self, control: (f32, f32), to: (f32, f32)) -> Draw<()> {
        self.command('Q', &[control, to])
    }

    fn curve_to(&mut self, first: (f32, f32), second: (f32, f32), to: (f32, f32)) -> Draw<()> {
        self.command('C', &[first, second, to])
    }

    fn close(&mut self) {
        self.path.push('Z');
    }
}

// ── TrueType outlines ────────────────────────────────────────────────

struct Glyf<'a, R> {
    reader: &'a mut R,
    loca: &'a Table,
    glyf: &'a Table,
    long_loca: bool,
    glyph_count: u16,
    /// Parts of composite glyphs drawn so far.
    components: u32,
}

impl<R: Read + Seek> Glyf<'_, R> {
    /// The record of `glyph`, empty for a glyph with nothing to draw.
    fn record(&mut self, glyph: u16) -> Draw<Vec<u8>> {
        if glyph >= self.glyph_count {
            return Err(Stop::Cannot);
        }
        let (from, to) = if self.long_loca {
            let pair = read_exact_at(self.reader, self.loca, u32::from(glyph) * 4, 8)?;
            (be_u32(&pair, 0), be_u32(&pair, 4))
        } else {
            let pair = read_exact_at(self.reader, self.loca, u32::from(glyph) * 2, 4)?;
            (
                u32::from(be_u16(&pair, 0)) * 2,
                u32::from(be_u16(&pair, 2)) * 2,
            )
        };
        if to < from || to - from > MAX_GLYPH_BYTES {
            return Err(Stop::Cannot);
        }
        read_exact_at(self.reader, self.glyf, from, (to - from) as usize)
    }

    fn outline(&mut self, glyph: u16, place: Affine, depth: u8, pen: &mut Pen) -> Draw<()> {
        let record = self.record(glyph)?;
        if record.is_empty() {
            return Ok(());
        }
        let mut bytes = Bytes::new(&record, 0);
        let contours = bytes.i16()?;
        bytes.take(8)?; // The bounding box.
        if contours >= 0 {
            return simple_glyph(&mut bytes, contours as usize, &place, pen);
        }
        if depth >= MAX_COMPOSITE_DEPTH {
            return Err(Stop::Cannot);
        }
        loop {
            self.components += 1;
            if self.components > MAX_COMPONENTS {
                return Err(Stop::Cannot);
            }
            let flags = bytes.u16()?;
            let part = bytes.u16()?;
            let (dx, dy) = if flags & 0x0001 != 0 {
                (f32::from(bytes.i16()?), f32::from(bytes.i16()?))
            } else {
                (f32::from(bytes.u8()? as i8), f32::from(bytes.u8()? as i8))
            };
            // Placed by matching two points rather than by an offset:
            // rare, and it takes the points of both glyphs to resolve.
            if flags & 0x0002 == 0 {
                return Err(Stop::Cannot);
            }
            let mut inner = Affine::shift(dx, dy);
            if flags & 0x0008 != 0 {
                let scale = bytes.f2dot14()?;
                inner.a = scale;
                inner.d = scale;
            } else if flags & 0x0040 != 0 {
                inner.a = bytes.f2dot14()?;
                inner.d = bytes.f2dot14()?;
            } else if flags & 0x0080 != 0 {
                inner.a = bytes.f2dot14()?;
                inner.b = bytes.f2dot14()?;
                inner.c = bytes.f2dot14()?;
                inner.d = bytes.f2dot14()?;
            }
            self.outline(part, place.after(&inner), depth + 1, pen)?;
            if flags & 0x0020 == 0 {
                return Ok(());
            }
        }
    }
}

fn simple_glyph(bytes: &mut Bytes, contours: usize, place: &Affine, pen: &mut Pen) -> Draw<()> {
    let mut ends = Vec::with_capacity(contours);
    for _ in 0..contours {
        ends.push(usize::from(bytes.u16()?));
    }
    let Some(last) = ends.last() else {
        return Ok(());
    };
    let count = last + 1;
    if count > MAX_POINTS {
        return Err(Stop::Cannot);
    }
    let instructions = usize::from(bytes.u16()?);
    bytes.take(instructions)?;

    let mut flags = Vec::with_capacity(count);
    while flags.len() < count {
        let flag = bytes.u8()?;
        let repeats = if flag & 0x08 != 0 {
            usize::from(bytes.u8()?)
        } else {
            0
        };
        if flags.len() + 1 + repeats > count {
            return Err(Stop::Cannot);
        }
        flags.resize(flags.len() + 1 + repeats, flag);
    }
    // Each coordinate is a step from the one before: a byte and a sign
    // bit, two bytes, or no bytes at all for "the same again".
    let mut axis = |short: u8, same: u8| -> Draw<Vec<f32>> {
        let mut value = 0i32;
        let mut values = Vec::with_capacity(count);
        for flag in &flags {
            if flag & short != 0 {
                let step = i32::from(bytes.u8()?);
                value += if flag & same != 0 { step } else { -step };
            } else if flag & same == 0 {
                value += i32::from(bytes.i16()?);
            }
            values.push(value as f32);
        }
        Ok(values)
    };
    let xs = axis(0x02, 0x10)?;
    let ys = axis(0x04, 0x20)?;

    let mut start = 0usize;
    for end in ends {
        if end < start || end >= count {
            return Err(Stop::Cannot);
        }
        let points: Vec<(f32, f32, bool)> = (start..=end)
            .map(|at| {
                let (x, y) = place.apply(xs[at], ys[at]);
                (x, y, flags[at] & 0x01 != 0)
            })
            .collect();
        contour(&points, pen)?;
        start = end + 1;
    }
    Ok(())
}

/// One closed contour of on-curve points and quadratic control points.
/// Two control points in a row stand for a curve that ends halfway
/// between them.
fn contour(points: &[(f32, f32, bool)], pen: &mut Pen) -> Draw<()> {
    let count = points.len();
    let middle = |a: (f32, f32), b: (f32, f32)| ((a.0 + b.0) / 2.0, (a.1 + b.1) / 2.0);
    let at = |index: usize| (points[index].0, points[index].1);
    let (first, last) = (points[0], points[count - 1]);
    // Start on the curve: at the first point, else the last, else halfway
    // between the two control points.
    let (start, from, steps) = if first.2 {
        (at(0), 1, count - 1)
    } else if last.2 {
        (at(count - 1), 0, count - 1)
    } else {
        (middle(at(0), at(count - 1)), 0, count)
    };
    pen.move_to(start)?;
    let mut control: Option<(f32, f32)> = None;
    for step in 0..steps {
        let index = (from + step) % count;
        let point = at(index);
        if points[index].2 {
            match control.take() {
                Some(held) => pen.quad_to(held, point)?,
                None => pen.line_to(point)?,
            }
        } else {
            if let Some(held) = control {
                pen.quad_to(held, middle(held, point))?;
            }
            control = Some(point);
        }
    }
    if let Some(held) = control {
        pen.quad_to(held, start)?;
    }
    pen.close();
    Ok(())
}

// ── CFF outlines ─────────────────────────────────────────────────────

/// An INDEX: a count of objects and where each ends.
#[derive(Clone, Copy)]
struct Index {
    count: usize,
    offset_size: usize,
    /// Where the offsets start.
    offsets: usize,
    /// What the offsets count from: one byte before the objects.
    base: usize,
    /// The first byte after the INDEX.
    end: usize,
}

impl Index {
    fn parse(data: &[u8], at: usize) -> Draw<Self> {
        let count = usize::from(need(u16_at(data, at))?);
        if count == 0 {
            return Ok(Self {
                count,
                offset_size: 1,
                offsets: at + 2,
                base: at + 2,
                end: at + 2,
            });
        }
        let offset_size = usize::from(*need(data.get(at + 2))?);
        if !(1..=4).contains(&offset_size) {
            return Err(Stop::Cannot);
        }
        let offsets = at + 3;
        let mut index = Self {
            count,
            offset_size,
            offsets,
            base: offsets + (count + 1) * offset_size - 1,
            end: 0,
        };
        index.end = need(index.base.checked_add(index.offset(data, count)?))?;
        if index.end > data.len() {
            return Err(Stop::Cannot);
        }
        Ok(index)
    }

    fn offset(&self, data: &[u8], object: usize) -> Draw<usize> {
        let at = self.offsets + object * self.offset_size;
        let raw = need(data.get(at..at + self.offset_size))?;
        Ok(raw
            .iter()
            .fold(0usize, |value, byte| value << 8 | usize::from(*byte)))
    }

    fn get<'a>(&self, data: &'a [u8], object: usize) -> Draw<&'a [u8]> {
        if object >= self.count {
            return Err(Stop::Cannot);
        }
        let from = self.offset(data, object)?;
        let to = self.offset(data, object + 1)?;
        if from == 0 || to < from {
            return Err(Stop::Cannot);
        }
        let from = need(self.base.checked_add(from))?;
        let to = need(self.base.checked_add(to))?;
        need(data.get(from..to))
    }
}

/// The whole-number operands of each operator in a DICT. A real number
/// reads as 0: none of the entries wanted here is one.
fn dict(data: &[u8], mut entry: impl FnMut(u16, &[i64])) -> Draw<()> {
    let mut bytes = Bytes::new(data, 0);
    let mut operands: Vec<i64> = Vec::new();
    while !bytes.done() {
        let first = bytes.u8()?;
        match first {
            0..=21 => {
                let operator = if first == 12 {
                    0x0c00 | u16::from(bytes.u8()?)
                } else {
                    u16::from(first)
                };
                entry(operator, &operands);
                operands.clear();
                continue;
            }
            28 => operands.push(i64::from(bytes.i16()?)),
            29 => operands.push(i64::from(bytes.i32()?)),
            30 => {
                // Packed decimal digits, ended by a nibble of all ones.
                loop {
                    let pair = bytes.u8()?;
                    if pair & 0x0f == 0x0f || pair >> 4 == 0x0f {
                        break;
                    }
                }
                operands.push(0);
            }
            32..=246 => operands.push(i64::from(first) - 139),
            247..=250 => {
                operands.push((i64::from(first) - 247) * 256 + i64::from(bytes.u8()?) + 108);
            }
            251..=254 => {
                operands.push(-(i64::from(first) - 251) * 256 - i64::from(bytes.u8()?) - 108);
            }
            _ => return Err(Stop::Cannot),
        }
        if operands.len() > MAX_STACK {
            return Err(Stop::Cannot);
        }
    }
    Ok(())
}

const OP_CHARSTRINGS: u16 = 17;
const OP_PRIVATE: u16 = 18;
const OP_SUBRS: u16 = 19;
const OP_CHARSTRING_TYPE: u16 = 0x0c06;
const OP_FD_ARRAY: u16 = 0x0c24;
const OP_FD_SELECT: u16 = 0x0c25;

/// The subroutines a glyph's program may call besides the global ones.
enum Locals {
    /// One set for the whole face.
    Face(Option<Index>),
    /// A CID-keyed face: `FDSelect` says which font dictionary a glyph
    /// goes by, and each has its own set.
    ByGlyph {
        select: usize,
        sets: Vec<Option<Index>>,
    },
}

struct Cff<'a> {
    data: &'a [u8],
    programs: Index,
    globals: Index,
    locals: Locals,
}

impl<'a> Cff<'a> {
    fn parse(data: &'a [u8]) -> Draw<Self> {
        // Major version 1. Version 2 lives in a table of its own.
        if *need(data.first())? != 1 {
            return Err(Stop::Cannot);
        }
        let header = usize::from(*need(data.get(2))?);
        let names = Index::parse(data, header)?;
        let tops = Index::parse(data, names.end)?;
        let strings = Index::parse(data, tops.end)?;
        let globals = Index::parse(data, strings.end)?;

        let mut programs = None;
        let mut private = None;
        let mut fd_array = None;
        let mut fd_select = None;
        let mut type2 = true;
        dict(tops.get(data, 0)?, |operator, operands| {
            match (operator, operands) {
                (OP_CHARSTRINGS, [at]) => programs = Some(*at),
                (OP_PRIVATE, [size, at]) => private = Some((*size, *at)),
                (OP_FD_ARRAY, [at]) => fd_array = Some(*at),
                (OP_FD_SELECT, [at]) => fd_select = Some(*at),
                (OP_CHARSTRING_TYPE, [kind]) => type2 = *kind == 2,
                _ => {}
            }
        })?;
        if !type2 {
            return Err(Stop::Cannot);
        }
        let place = |at: i64| need(usize::try_from(at).ok().filter(|at| *at < data.len()));
        let programs = Index::parse(data, place(need(programs)?)?)?;

        let locals = match (fd_array, fd_select) {
            (Some(array), Some(select)) => {
                let fonts = Index::parse(data, place(array)?)?;
                if fonts.count > MAX_FONT_DICTS {
                    return Err(Stop::Cannot);
                }
                let mut sets = Vec::with_capacity(fonts.count);
                for font in 0..fonts.count {
                    let mut private = None;
                    dict(fonts.get(data, font)?, |operator, operands| {
                        if let (OP_PRIVATE, [size, at]) = (operator, operands) {
                            private = Some((*size, *at));
                        }
                    })?;
                    sets.push(Self::subroutines(data, private)?);
                }
                Locals::ByGlyph {
                    select: place(select)?,
                    sets,
                }
            }
            _ => Locals::Face(Self::subroutines(data, private)?),
        };
        Ok(Self {
            data,
            programs,
            globals,
            locals,
        })
    }

    /// The local subroutines a Private DICT points at, if it has any.
    fn subroutines(data: &[u8], private: Option<(i64, i64)>) -> Draw<Option<Index>> {
        let Some((size, at)) = private else {
            return Ok(None);
        };
        let at = need(usize::try_from(at).ok())?;
        let size = need(usize::try_from(size).ok())?;
        let end = need(at.checked_add(size))?;
        let mut subrs = None;
        dict(need(data.get(at..end))?, |operator, operands| {
            if let (OP_SUBRS, [offset]) = (operator, operands) {
                subrs = Some(*offset);
            }
        })?;
        match subrs {
            // Counted from the start of the Private DICT.
            Some(offset) => {
                let offset = need(usize::try_from(offset).ok())?;
                Ok(Some(Index::parse(data, need(at.checked_add(offset))?)?))
            }
            None => Ok(None),
        }
    }

    fn locals_of(&self, glyph: u16) -> Draw<Option<Index>> {
        let (select, sets) = match &self.locals {
            Locals::Face(set) => return Ok(*set),
            Locals::ByGlyph { select, sets } => (*select, sets),
        };
        let data = self.data;
        let font = match *need(data.get(select))? {
            0 => usize::from(*need(data.get(select + 1 + usize::from(glyph)))?),
            3 => {
                // Ranges sorted by first glyph, closed by a sentinel.
                let ranges = usize::from(need(u16_at(data, select + 1))?);
                let first = |range: usize| need(u16_at(data, select + 3 + range * 3));
                let (mut low, mut high) = (0usize, ranges);
                while low < high {
                    let middle = low + (high - low) / 2;
                    if first(middle)? <= glyph {
                        low = middle + 1;
                    } else {
                        high = middle;
                    }
                }
                let range = need(low.checked_sub(1))?;
                if glyph >= first(ranges)? {
                    return Err(Stop::Cannot);
                }
                usize::from(*need(data.get(select + 3 + range * 3 + 2))?)
            }
            _ => return Err(Stop::Cannot),
        };
        Ok(*need(sets.get(font))?)
    }

    fn outline(&self, glyph: u16, x: f32, ops: &mut u32, pen: &mut Pen) -> Draw<()> {
        let program = self.programs.get(self.data, usize::from(glyph))?;
        let mut run = Type2 {
            data: self.data,
            globals: self.globals,
            locals: self.locals_of(glyph)?,
            stack: Vec::with_capacity(48),
            x,
            y: 0.0,
            stems: 0,
            open: false,
            ops,
            pen,
        };
        run.run(program, 0)?;
        if run.open {
            run.pen.close();
        }
        Ok(())
    }
}

/// One glyph's Type 2 program being run. Hints are counted, so that the
/// masks that follow them can be stepped over, and otherwise ignored.
struct Type2<'a, 'b> {
    data: &'a [u8],
    globals: Index,
    locals: Option<Index>,
    stack: Vec<f32>,
    x: f32,
    y: f32,
    stems: usize,
    open: bool,
    ops: &'b mut u32,
    pen: &'b mut Pen,
}

impl Type2<'_, '_> {
    fn push(&mut self, value: f32) -> Draw<()> {
        if self.stack.len() >= MAX_STACK {
            return Err(Stop::Cannot);
        }
        self.stack.push(value);
        Ok(())
    }

    fn move_by(&mut self, dx: f32, dy: f32) -> Draw<()> {
        if self.open {
            self.pen.close();
        }
        self.x += dx;
        self.y += dy;
        self.open = true;
        self.pen.move_to((self.x, self.y))
    }

    fn line_by(&mut self, dx: f32, dy: f32) -> Draw<()> {
        self.x += dx;
        self.y += dy;
        self.pen.line_to((self.x, self.y))
    }

    /// A curve whose control points and end are each a step from the
    /// point before.
    fn curve_by(&mut self, steps: [f32; 6]) -> Draw<()> {
        let first = (self.x + steps[0], self.y + steps[1]);
        let second = (first.0 + steps[2], first.1 + steps[3]);
        let to = (second.0 + steps[4], second.1 + steps[5]);
        (self.x, self.y) = to;
        self.pen.curve_to(first, second, to)
    }

    /// A curve that ends at a given point rather than a step away.
    fn curve_onto(&mut self, steps: [f32; 4], to: (f32, f32)) -> Draw<()> {
        let first = (self.x + steps[0], self.y + steps[1]);
        let second = (first.0 + steps[2], first.1 + steps[3]);
        (self.x, self.y) = to;
        self.pen.curve_to(first, second, to)
    }

    /// Run `program`. `true` once the glyph has ended, `false` when a
    /// subroutine returns to its caller.
    fn run(&mut self, program: &[u8], depth: u8) -> Draw<bool> {
        let mut bytes = Bytes::new(program, 0);
        while !bytes.done() {
            *self.ops += 1;
            if *self.ops > MAX_OPS {
                return Err(Stop::Cannot);
            }
            let first = bytes.u8()?;
            match first {
                28 => {
                    let value = f32::from(bytes.i16()?);
                    self.push(value)?;
                    continue;
                }
                32..=246 => {
                    self.push(f32::from(first) - 139.0)?;
                    continue;
                }
                247..=250 => {
                    let value = (f32::from(first) - 247.0) * 256.0 + f32::from(bytes.u8()?) + 108.0;
                    self.push(value)?;
                    continue;
                }
                251..=254 => {
                    let value =
                        -(f32::from(first) - 251.0) * 256.0 - f32::from(bytes.u8()?) - 108.0;
                    self.push(value)?;
                    continue;
                }
                255 => {
                    let value = bytes.i32()? as f32 / 65536.0;
                    self.push(value)?;
                    continue;
                }
                _ => {}
            }

            // An operator. The first one of a glyph to clear the stack
            // may find one operand too many under its own, the glyph's
            // width: each takes its operands from the top and leaves it.
            let stack = std::mem::take(&mut self.stack);
            let count = stack.len();
            match first {
                // Stem hints, two operands each.
                1 | 3 | 18 | 23 => self.stems += count / 2,
                // A mask over the stems: a bit each, in whole bytes.
                // Stems still on the stack are vertical ones.
                19 | 20 => {
                    self.stems += count / 2;
                    bytes.take(self.stems.div_ceil(8))?;
                }
                21 if count >= 2 => self.move_by(stack[count - 2], stack[count - 1])?,
                22 if count >= 1 => self.move_by(stack[count - 1], 0.0)?,
                4 if count >= 1 => self.move_by(0.0, stack[count - 1])?,
                5 => {
                    for step in stack.chunks_exact(2) {
                        self.line_by(step[0], step[1])?;
                    }
                }
                // Lines that take turns: across then up, or up then across.
                6 | 7 => {
                    let mut across = first == 6;
                    for step in &stack {
                        if across {
                            self.line_by(*step, 0.0)?;
                        } else {
                            self.line_by(0.0, *step)?;
                        }
                        across = !across;
                    }
                }
                8 => {
                    for steps in stack.chunks_exact(6) {
                        self.curve_by([
                            steps[0], steps[1], steps[2], steps[3], steps[4], steps[5],
                        ])?;
                    }
                }
                // Curves, then one line.
                24 if count >= 8 => {
                    let (curves, line) = stack.split_at(count - 2);
                    for steps in curves.chunks_exact(6) {
                        self.curve_by([
                            steps[0], steps[1], steps[2], steps[3], steps[4], steps[5],
                        ])?;
                    }
                    self.line_by(line[0], line[1])?;
                }
                // Lines, then one curve.
                25 if count >= 8 => {
                    let (lines, steps) = stack.split_at(count - 6);
                    for step in lines.chunks_exact(2) {
                        self.line_by(step[0], step[1])?;
                    }
                    self.curve_by([steps[0], steps[1], steps[2], steps[3], steps[4], steps[5]])?;
                }
                // Curves that leave and arrive vertically (26) or
                // horizontally (27), the first allowed a sideways start.
                26 | 27 => {
                    let (mut side, rest) = if count % 4 == 1 {
                        (stack[0], &stack[1..])
                    } else {
                        (0.0, &stack[..])
                    };
                    for steps in rest.chunks_exact(4) {
                        if first == 26 {
                            self.curve_by([side, steps[0], steps[1], steps[2], 0.0, steps[3]])?;
                        } else {
                            self.curve_by([steps[0], side, steps[1], steps[2], steps[3], 0.0])?;
                        }
                        side = 0.0;
                    }
                }
                // Curves that take turns leaving vertically and
                // horizontally. A fifth operand on the last one bends
                // its end off the axis.
                30 | 31 => {
                    let mut across = first == 31;
                    let mut at = 0;
                    while at + 4 <= count {
                        let extra = if count - at == 5 { stack[at + 4] } else { 0.0 };
                        let steps = &stack[at..at + 4];
                        if across {
                            self.curve_by([steps[0], 0.0, steps[1], steps[2], extra, steps[3]])?;
                        } else {
                            self.curve_by([0.0, steps[0], steps[1], steps[2], steps[3], extra])?;
                        }
                        across = !across;
                        at += 4;
                    }
                }
                10 | 29 if count >= 1 => {
                    let index = if first == 10 {
                        need(self.locals)?
                    } else {
                        self.globals
                    };
                    // Numbered around zero, so that the commonest take
                    // one byte to name.
                    let bias = match index.count {
                        0..=1239 => 107,
                        1240..=33899 => 1131,
                        _ => 32768,
                    };
                    let number = stack[count - 1] as i64 + bias;
                    let routine = index.get(self.data, need(usize::try_from(number).ok())?)?;
                    if depth >= MAX_SUBR_DEPTH {
                        return Err(Stop::Cannot);
                    }
                    // The routine works on what the caller had stacked.
                    self.stack = stack;
                    self.stack.pop();
                    if self.run(routine, depth + 1)? {
                        return Ok(true);
                    }
                }
                11 => {
                    self.stack = stack;
                    return Ok(false);
                }
                14 => return Ok(true),
                12 => self.flex(bytes.u8()?, &stack)?,
                _ => return Err(Stop::Cannot),
            }
        }
        Ok(false)
    }

    /// The four flex operators: two curves that meet at a nearly flat
    /// joint. Drawn as the two curves.
    fn flex(&mut self, operator: u8, stack: &[f32]) -> Draw<()> {
        let (x0, y0) = (self.x, self.y);
        match (operator, stack) {
            (34, [dx1, dx2, dy2, dx3, dx4, dx5, dx6]) => {
                self.curve_by([*dx1, 0.0, *dx2, *dy2, *dx3, 0.0])?;
                let x = self.x + dx4 + dx5 + dx6;
                self.curve_onto([*dx4, 0.0, *dx5, -dy2], (x, y0))
            }
            (35, [a, b, c, d, e, f, g, h, i, j, k, l, _depth]) => {
                self.curve_by([*a, *b, *c, *d, *e, *f])?;
                self.curve_by([*g, *h, *i, *j, *k, *l])
            }
            (36, [dx1, dy1, dx2, dy2, dx3, dx4, dx5, dy5, dx6]) => {
                self.curve_by([*dx1, *dy1, *dx2, *dy2, *dx3, 0.0])?;
                let x = self.x + dx4 + dx5 + dx6;
                self.curve_onto([*dx4, 0.0, *dx5, *dy5], (x, y0))
            }
            (37, [dx1, dy1, dx2, dy2, dx3, dy3, dx4, dy4, dx5, dy5, last]) => {
                self.curve_by([*dx1, *dy1, *dx2, *dy2, *dx3, *dy3])?;
                let dx = dx1 + dx2 + dx3 + dx4 + dx5;
                let dy = dy1 + dy2 + dy3 + dy4 + dy5;
                // The last step runs along whichever way the flex mostly
                // goes, and the other coordinate comes back to the start.
                let to = if dx.abs() > dy.abs() {
                    (self.x + dx4 + dx5 + last, y0)
                } else {
                    (x0, self.y + dy4 + dy5 + last)
                };
                self.curve_onto([*dx4, *dy4, *dx5, *dy5], to)
            }
            _ => Err(Stop::Cannot),
        }
    }
}

#[cfg(test)]
pub(super) mod tests;
