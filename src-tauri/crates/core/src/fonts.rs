//! Read an installed font file for what a font picker needs: the names of
//! each face in every language the file gives them, its weight, the face's
//! bytes standing alone, and ([`outline_text`]) a name drawn in the face
//! without loading it.
//!
//! A picker cannot go by the family name alone. A webview does not always
//! let a page name a font the user installed (WKWebView on macOS refuses
//! all of them), so the page is handed the file and builds the face from
//! its bytes. That takes knowing which file holds which family, and a
//! collection (`.ttc`) holds several: a page given the collection gets its
//! first face whatever it asked for, so [`extract_face`] rewrites the one
//! wanted as a font of its own.
//!
//! The names come from the `name` table rather than from the system, which
//! answers in the system's language only: a font called 蘋方-繁 is found
//! by that name on an English system too.
//!
//! A font file is input like any other. Every offset and count is checked
//! against the file before it is followed, the tables read whole are
//! capped, and nothing here allocates on a length the file states without
//! checking it first. Only the handful of tables named above are read, by
//! seeking, so listing a few hundred fonts does not read a few gigabytes.

use std::io::{self, Read, Seek, SeekFrom};

mod classify;
mod outline;

pub use classify::{Coverage, FontScript, FontShape};
pub use outline::{
    outline_text, outline_text_tracked, TextOutline, MAX_OUTLINE_CHARS, MAX_TRACKING,
};

/// A file holds at most this many faces. The largest collections in the
/// wild hold a few dozen.
const MAX_FACES: u32 = 256;
/// A face has at most this many tables; real ones have ten to thirty.
const MAX_TABLES: u16 = 256;
/// The `name` table is read whole, up to this. Past it the face is
/// refused: a megabyte of names is not a font's.
const MAX_NAME_TABLE: u32 = 1024 * 1024;
/// A name longer than this is not shown, in characters.
const MAX_NAME_CHARS: usize = 128;
/// Names kept per face beside the main one.
const MAX_LOCALIZED: usize = 12;

const TAG_TTCF: u32 = u32::from_be_bytes(*b"ttcf");
const TAG_OTTO: u32 = u32::from_be_bytes(*b"OTTO");
const TAG_TRUE: u32 = u32::from_be_bytes(*b"true");
const TAG_NAME: u32 = u32::from_be_bytes(*b"name");
const TAG_OS2: u32 = u32::from_be_bytes(*b"OS/2");
const TAG_HEAD: u32 = u32::from_be_bytes(*b"head");
const TAG_FVAR: u32 = u32::from_be_bytes(*b"fvar");
const TAG_WGHT: u32 = u32::from_be_bytes(*b"wght");
const SFNT_TRUETYPE: u32 = 0x0001_0000;

/// What the whole file sums to once `head.checkSumAdjustment` is right.
const CHECKSUM_MAGIC: u32 = 0xB1B0_AFBA;

#[derive(Debug, thiserror::Error)]
pub enum FontError {
    #[error("font file could not be read: {0}")]
    Io(#[from] io::Error),
    /// Not an OpenType or TrueType file, or a collection of them. A WOFF
    /// is one of these: it is a font, but not one read here.
    #[error("not an OpenType font")]
    NotAFont,
    #[error("malformed font: {0}")]
    Malformed(&'static str),
    #[error("the file has no face {0}")]
    NoSuchFace(u32),
    #[error("the face is larger than the limit")]
    TooLarge,
}

/// A name of a family in one language.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LocalizedName {
    /// `zh-TW`, `zh-CN`, `zh-HK`, `ja`, `ko`, or empty for any other
    /// language: enough to choose the one to show beside the main name.
    pub lang: String,
    pub name: String,
}

/// One face of a font file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FaceInfo {
    /// Its place in the file: `0` for a single font.
    pub index: u32,
    /// The family, by the name a face of any weight shares (the
    /// typographic family when the file states one), in English when the
    /// file has it.
    pub family: String,
    /// The family's other names, the ones a search should also find.
    pub localized: Vec<LocalizedName>,
    /// "Regular", "Bold Italic", …
    pub style: String,
    /// 1 to 1000, 400 being regular.
    pub weight: u16,
    /// 1 (ultra-condensed) to 9 (ultra-expanded), 5 being normal.
    pub width: u16,
    pub italic: bool,
    /// The range of the weight axis when the face is variable along it.
    pub weight_axis: Option<(u16, u16)>,
    /// The writings it has the characters of.
    pub coverage: Coverage,
    /// How its strokes end, as far as the file says.
    pub shape: FontShape,
    /// The bytes [`extract_face`] returns for it.
    pub size: u64,
}

struct Table {
    tag: u32,
    checksum: u32,
    offset: u32,
    length: u32,
}

/// Every face of the font in `reader`. A face with no usable family name
/// is left out: there is nothing to list it under.
pub fn read_faces<R: Read + Seek>(reader: &mut R) -> Result<Vec<FaceInfo>, FontError> {
    let file_len = reader.seek(SeekFrom::End(0))?;
    let offsets = face_offsets(reader, file_len)?;
    let mut faces = Vec::with_capacity(offsets.len());
    for (index, offset) in offsets.into_iter().enumerate() {
        let tables = read_directory(reader, offset, file_len)?;
        if let Some(face) = describe(reader, index as u32, &tables)? {
            faces.push(face);
        }
    }
    Ok(faces)
}

/// Face `index` of the font in `reader` as a font file of its own, or
/// [`FontError::TooLarge`] past `max_bytes`.
///
/// A single font comes back as it is. A face of a collection is written
/// out with its own table directory, its tables copied and the checksum
/// of the whole set right again.
pub fn extract_face<R: Read + Seek>(
    reader: &mut R,
    index: u32,
    max_bytes: u64,
) -> Result<Vec<u8>, FontError> {
    let file_len = reader.seek(SeekFrom::End(0))?;
    let offsets = face_offsets(reader, file_len)?;
    let offset = *offsets
        .get(index as usize)
        .ok_or(FontError::NoSuchFace(index))?;
    let collection = offsets.len() > 1 || offset != 0;
    if !collection {
        if file_len > max_bytes {
            return Err(FontError::TooLarge);
        }
        // The directory is still read, so a file that is not a font is
        // refused here rather than handed to the page.
        read_directory(reader, 0, file_len)?;
        let mut bytes = Vec::with_capacity(file_len as usize);
        reader.seek(SeekFrom::Start(0))?;
        reader.take(file_len).read_to_end(&mut bytes)?;
        return Ok(bytes);
    }

    let version = read_u32_at(reader, offset)?;
    let tables = read_directory(reader, offset, file_len)?;
    let size = standalone_size(&tables);
    if size > max_bytes {
        return Err(FontError::TooLarge);
    }

    let count = tables.len() as u16;
    let entry_selector = 15 - count.leading_zeros() as u16;
    let search_range = (1u16 << entry_selector) * 16;
    let mut out = Vec::with_capacity(size as usize);
    out.extend_from_slice(&version.to_be_bytes());
    out.extend_from_slice(&count.to_be_bytes());
    out.extend_from_slice(&search_range.to_be_bytes());
    out.extend_from_slice(&entry_selector.to_be_bytes());
    out.extend_from_slice(&(count * 16 - search_range).to_be_bytes());

    let mut data_offset = 12 + 16 * tables.len() as u32;
    let mut head_at = None;
    for table in &tables {
        out.extend_from_slice(&table.tag.to_be_bytes());
        out.extend_from_slice(&table.checksum.to_be_bytes());
        out.extend_from_slice(&data_offset.to_be_bytes());
        out.extend_from_slice(&table.length.to_be_bytes());
        if table.tag == TAG_HEAD && table.length >= 12 {
            head_at = Some(data_offset as usize);
        }
        data_offset += pad4(table.length);
    }
    for table in &tables {
        reader.seek(SeekFrom::Start(u64::from(table.offset)))?;
        let start = out.len();
        reader
            .by_ref()
            .take(u64::from(table.length))
            .read_to_end(&mut out)?;
        if out.len() - start != table.length as usize {
            return Err(FontError::Malformed("table cut short"));
        }
        out.resize(start + pad4(table.length) as usize, 0);
    }

    // `head` carries a correction that makes the whole file sum to a
    // constant. It was right for the collection, not for this face alone.
    if let Some(head) = head_at {
        out[head + 8..head + 12].fill(0);
        let adjustment = CHECKSUM_MAGIC.wrapping_sub(checksum(&out));
        out[head + 8..head + 12].copy_from_slice(&adjustment.to_be_bytes());
    }
    Ok(out)
}

/// Where each face's table directory starts.
fn face_offsets<R: Read + Seek>(reader: &mut R, file_len: u64) -> Result<Vec<u64>, FontError> {
    if file_len < 12 {
        return Err(FontError::NotAFont);
    }
    let tag = read_u32_at(reader, 0)?;
    if tag != TAG_TTCF {
        return if is_sfnt(tag) {
            Ok(vec![0])
        } else {
            Err(FontError::NotAFont)
        };
    }
    let count = read_u32_at(reader, 8)?;
    if count == 0 || count > MAX_FACES {
        return Err(FontError::Malformed("face count"));
    }
    let mut raw = vec![0u8; count as usize * 4];
    reader.seek(SeekFrom::Start(12))?;
    reader.read_exact(&mut raw)?;
    raw.chunks_exact(4)
        .map(|chunk| {
            let offset = u64::from(be_u32(chunk, 0));
            if offset + 12 > file_len {
                Err(FontError::Malformed("face offset"))
            } else {
                Ok(offset)
            }
        })
        .collect()
}

fn is_sfnt(tag: u32) -> bool {
    matches!(tag, SFNT_TRUETYPE | TAG_OTTO | TAG_TRUE)
}

fn read_directory<R: Read + Seek>(
    reader: &mut R,
    offset: u64,
    file_len: u64,
) -> Result<Vec<Table>, FontError> {
    let mut header = [0u8; 12];
    reader.seek(SeekFrom::Start(offset))?;
    reader.read_exact(&mut header)?;
    if !is_sfnt(be_u32(&header, 0)) {
        return Err(FontError::NotAFont);
    }
    let count = be_u16(&header, 4);
    if count == 0 || count > MAX_TABLES {
        return Err(FontError::Malformed("table count"));
    }
    let mut raw = vec![0u8; usize::from(count) * 16];
    reader.read_exact(&mut raw)?;
    raw.chunks_exact(16)
        .map(|record| {
            let table = Table {
                tag: be_u32(record, 0),
                checksum: be_u32(record, 4),
                offset: be_u32(record, 8),
                length: be_u32(record, 12),
            };
            if u64::from(table.offset) + u64::from(table.length) > file_len {
                Err(FontError::Malformed("table past the end of the file"))
            } else {
                Ok(table)
            }
        })
        .collect()
}

fn standalone_size(tables: &[Table]) -> u64 {
    12 + 16 * tables.len() as u64
        + tables
            .iter()
            .map(|table| u64::from(pad4(table.length)))
            .sum::<u64>()
}

/// `length` rounded up to the four bytes a table is aligned on. Saturating:
/// a length that would wrap is one no file can hold, and the size check
/// that follows refuses it.
fn pad4(length: u32) -> u32 {
    length.saturating_add(3) & !3
}

fn describe<R: Read + Seek>(
    reader: &mut R,
    index: u32,
    tables: &[Table],
) -> Result<Option<FaceInfo>, FontError> {
    let find = |tag: u32| tables.iter().find(|table| table.tag == tag);
    let Some(name_table) = find(TAG_NAME) else {
        return Ok(None);
    };
    if name_table.length > MAX_NAME_TABLE {
        return Ok(None);
    }
    let names = Names::parse(&read_table(reader, name_table, MAX_NAME_TABLE)?);
    // The typographic family is the one every weight shares; the plain
    // family of a file that has both is "Noto Sans TC Thin".
    let family_id = if names.has(16) { 16 } else { 1 };
    let Some(family) = names.main(family_id) else {
        return Ok(None);
    };
    let style = names
        .main(if names.has(17) { 17 } else { 2 })
        .unwrap_or_else(|| "Regular".to_string());
    let localized = names.localized(family_id, &family);

    let (mut weight, mut width, mut italic) = (400u16, 5u16, false);
    let (mut panose, mut family_class) = ([0u8; 10], 0u16);
    if let Some(table) = find(TAG_OS2) {
        let os2 = read_table(reader, table, 64)?;
        if os2.len() >= 8 {
            weight = be_u16(&os2, 4);
            width = be_u16(&os2, 6);
        }
        if os2.len() >= 42 {
            family_class = be_u16(&os2, 30);
            panose.copy_from_slice(&os2[32..42]);
        }
        if os2.len() >= 64 {
            // Bit 0 is italic, bit 9 oblique: slanted either way.
            italic = be_u16(&os2, 62) & 0x0201 != 0;
        }
    }
    // `head` says bold and italic too, and is all an old font has. Some
    // fonts set the slant there or in the style's name and not in `OS/2`
    // (Helvetica Neue's "Thin Italic" among them), so any of the three
    // saying so is taken.
    if let Some(table) = find(TAG_HEAD) {
        let head = read_table(reader, table, 46)?;
        if head.len() >= 46 {
            let mac_style = be_u16(&head, 44);
            if find(TAG_OS2).is_none() && mac_style & 1 != 0 {
                weight = 700;
            }
            italic |= mac_style & 2 != 0;
        }
    }
    let style_words = style.to_lowercase();
    italic |= style_words.contains("italic") || style_words.contains("oblique");
    // 400 is what a font tool leaves when nobody set the weight, and some
    // families ship a Light, a Regular and a Bold that all say it: the
    // style's own word is then the only thing that tells them apart. The
    // same for a weight off the hundreds, where a Thin and an ExtraLight
    // can share 250.
    let unset = weight == 400;
    // Not the old 1 to 9 scale, which is read further down.
    let odd = weight > 9 && weight % 100 != 0;
    if unset || odd {
        match weight_said(&style_words) {
            // "Regular" beside an odd weight is no better than the weight.
            Some(400) if odd => {}
            Some(said) => weight = said,
            None => {}
        }
    }
    let weight_axis = match find(TAG_FVAR) {
        Some(table) => weight_axis(&read_table(reader, table, 64 * 1024)?),
        None => None,
    };

    let found = outline::covers(
        reader,
        tables,
        &[
            classify::SAMPLE_LATIN,
            classify::SAMPLE_HANT,
            classify::SAMPLE_HANS,
            classify::SAMPLE_KANA,
            classify::SAMPLE_HANGUL,
            classify::SAMPLE_BOPOMOFO,
        ],
    )?;
    let coverage = Coverage {
        latin: found[0],
        hant: found[1],
        hans: found[2],
        kana: found[3],
        hangul: found[4],
        bopomofo: found[5],
    };
    let mut names_said = vec![family.as_str()];
    names_said.extend(localized.iter().map(|name| name.name.as_str()));
    let shape = classify::shape(
        &names_said,
        !matches!(coverage.script(), FontScript::Latin | FontScript::Other),
        &panose,
        family_class,
    );

    Ok(Some(FaceInfo {
        index,
        family,
        localized,
        style,
        // Some old fonts state the weight on a 1 to 9 scale.
        weight: if (1..=9).contains(&weight) {
            weight * 100
        } else {
            weight.clamp(1, 1000)
        },
        width: if (1..=9).contains(&width) { width } else { 5 },
        italic,
        weight_axis,
        coverage,
        shape,
        size: standalone_size(tables),
    }))
}

/// The weight a style's name states, `style` in lower case: "Demibold",
/// "Extra Light Italic", "W6". `None` for a name that states none.
fn weight_said(style: &str) -> Option<u16> {
    let joined: String = style
        .chars()
        .filter(|ch| !matches!(ch, ' ' | '-' | '_'))
        .collect();
    // The longer word first: "extralight" holds "light", "semibold"
    // holds "bold".
    const WORDS: &[(&str, u16)] = &[
        ("hairline", 100),
        ("thin", 100),
        ("extralight", 200),
        ("ultralight", 200),
        ("semilight", 350),
        ("demilight", 350),
        ("light", 300),
        ("extrabold", 800),
        ("ultrabold", 800),
        ("semibold", 600),
        ("demibold", 600),
        ("bold", 700),
        ("heavy", 900),
        ("black", 900),
        ("medium", 500),
        ("regular", 400),
        ("normal", 400),
        ("book", 400),
    ];
    if let Some((_, weight)) = WORDS.iter().find(|(word, _)| joined.contains(word)) {
        return Some(*weight);
    }
    // "W3" to "W9", the way Japanese families number theirs.
    let bytes = joined.as_bytes();
    bytes.windows(2).enumerate().find_map(|(at, pair)| {
        let alone = bytes
            .get(at + 2)
            .map_or(true, |next| !next.is_ascii_digit());
        (pair[0] == b'w' && (b'1'..=b'9').contains(&pair[1]) && alone)
            .then(|| u16::from(pair[1] - b'0') * 100)
    })
}

/// The first `limit` bytes of `table`, or all of it when it is shorter.
fn read_table<R: Read + Seek>(
    reader: &mut R,
    table: &Table,
    limit: u32,
) -> Result<Vec<u8>, FontError> {
    let length = table.length.min(limit);
    let mut bytes = Vec::with_capacity(length as usize);
    reader.seek(SeekFrom::Start(u64::from(table.offset)))?;
    reader
        .by_ref()
        .take(u64::from(length))
        .read_to_end(&mut bytes)?;
    Ok(bytes)
}

/// The range of the `wght` axis in an `fvar` table, as whole weights.
fn weight_axis(fvar: &[u8]) -> Option<(u16, u16)> {
    if fvar.len() < 16 {
        return None;
    }
    let axes = usize::from(be_u16(fvar, 4));
    let count = usize::from(be_u16(fvar, 8));
    let size = usize::from(be_u16(fvar, 10));
    if size < 20 {
        return None;
    }
    (0..count)
        .map(|i| axes + i * size)
        .take_while(|start| start + 20 <= fvar.len())
        .find(|&start| be_u32(fvar, start) == TAG_WGHT)
        .and_then(|start| {
            // 16.16 fixed point: the whole part is the weight.
            let min = be_u16(fvar, start + 4);
            let max = be_u16(fvar, start + 12);
            (min >= 1 && max <= 1000 && min < max).then_some((min, max))
        })
}

/// One entry of the `name` table, decoded.
struct NameEntry {
    id: u16,
    /// Lower is better when choosing the name to show: see [`rank`].
    rank: u8,
    lang: &'static str,
    text: String,
}

struct Names(Vec<NameEntry>);

impl Names {
    fn parse(table: &[u8]) -> Self {
        let mut entries = Vec::new();
        if table.len() < 6 {
            return Self(entries);
        }
        let count = usize::from(be_u16(table, 2));
        let storage = usize::from(be_u16(table, 4));
        for i in 0..count {
            let record = 6 + i * 12;
            if record + 12 > table.len() {
                break;
            }
            let id = be_u16(table, record + 6);
            if !matches!(id, 1 | 2 | 16 | 17) {
                continue;
            }
            let platform = be_u16(table, record);
            let encoding = be_u16(table, record + 2);
            let language = be_u16(table, record + 4);
            let start = storage + usize::from(be_u16(table, record + 10));
            let end = start + usize::from(be_u16(table, record + 8));
            let Some(raw) = table.get(start..end) else {
                continue;
            };
            let Some(text) = decode_name(platform, encoding, raw).and_then(clean_name) else {
                continue;
            };
            entries.push(NameEntry {
                id,
                rank: rank(platform, language),
                lang: lang_tag(platform, language),
                text,
            });
        }
        Self(entries)
    }

    fn has(&self, id: u16) -> bool {
        self.0.iter().any(|entry| entry.id == id)
    }

    /// The name to show for `id`: the English one where there is one.
    fn main(&self, id: u16) -> Option<String> {
        self.0
            .iter()
            .filter(|entry| entry.id == id)
            .min_by_key(|entry| entry.rank)
            .map(|entry| entry.text.clone())
    }

    /// The other names of `id`, each once, the ones in a language this
    /// module names first.
    fn localized(&self, id: u16, main: &str) -> Vec<LocalizedName> {
        let mut out: Vec<LocalizedName> = Vec::new();
        let mut entries: Vec<&NameEntry> = self.0.iter().filter(|entry| entry.id == id).collect();
        entries.sort_by_key(|entry| entry.lang.is_empty());
        for entry in entries {
            if entry.text == main || out.iter().any(|known| known.name == entry.text) {
                continue;
            }
            out.push(LocalizedName {
                lang: entry.lang.to_string(),
                name: entry.text.clone(),
            });
            if out.len() == MAX_LOCALIZED {
                break;
            }
        }
        out
    }
}

/// How good an entry is as the name to show, lower being better: the
/// Windows platform's English first (always UTF-16, where the Macintosh
/// platform's legacy encodings are often mislabelled), then any English,
/// then whatever there is.
fn rank(platform: u16, language: u16) -> u8 {
    match (platform, language) {
        (3, 0x0409) => 0,
        (3, lang) if lang & 0x03ff == 0x09 => 1,
        (0, _) => 2,
        (1, 0) => 3,
        (3, _) => 4,
        _ => 5,
    }
}

fn lang_tag(platform: u16, language: u16) -> &'static str {
    match platform {
        3 => match language {
            0x0404 => "zh-TW",
            0x0804 | 0x1004 => "zh-CN",
            0x0c04 | 0x1404 => "zh-HK",
            lang if lang & 0x03ff == 0x11 => "ja",
            lang if lang & 0x03ff == 0x12 => "ko",
            _ => "",
        },
        1 => match language {
            11 => "ja",
            19 => "zh-TW",
            23 => "ko",
            33 => "zh-CN",
            _ => "",
        },
        _ => "",
    }
}

/// The text of a name record, or `None` when its encoding is not one read
/// here or the bytes are not in it.
fn decode_name(platform: u16, encoding: u16, raw: &[u8]) -> Option<String> {
    match platform {
        // Unicode, and Windows, whose strings are UTF-16 whatever the
        // encoding the record states.
        0 | 3 => {
            if raw.len() % 2 != 0 {
                return None;
            }
            let units: Vec<u16> = raw.chunks_exact(2).map(|pair| be_u16(pair, 0)).collect();
            String::from_utf16(&units).ok()
        }
        1 => {
            let legacy = match encoding {
                // Roman: only its ASCII half is trusted. Fonts that store
                // Shift_JIS or Big5 under this label are common, and
                // reading those as Mac Roman gives a name of accents.
                0 => {
                    return raw
                        .is_ascii()
                        .then(|| String::from_utf8_lossy(raw).into_owned());
                }
                1 => encoding_rs::SHIFT_JIS,
                2 => encoding_rs::BIG5,
                3 => encoding_rs::EUC_KR,
                25 => encoding_rs::GBK,
                _ => return None,
            };
            legacy
                .decode_without_bom_handling_and_without_replacement(raw)
                .map(|text| text.into_owned())
        }
        _ => None,
    }
}

/// A name fit to show: trimmed, not empty, not overlong and with no
/// control character.
fn clean_name(text: String) -> Option<String> {
    let name = text.trim_matches(|c: char| c.is_whitespace() || c == '\0');
    let fit = !name.is_empty()
        && name.chars().count() <= MAX_NAME_CHARS
        && !name.chars().any(char::is_control);
    fit.then(|| name.to_string())
}

/// The sum of `bytes` as big-endian 32-bit words, the last one padded
/// with zeros: the checksum the format uses throughout.
fn checksum(bytes: &[u8]) -> u32 {
    let mut chunks = bytes.chunks_exact(4);
    let mut sum = chunks
        .by_ref()
        .fold(0u32, |sum, word| sum.wrapping_add(be_u32(word, 0)));
    let rest = chunks.remainder();
    if !rest.is_empty() {
        let mut last = [0u8; 4];
        last[..rest.len()].copy_from_slice(rest);
        sum = sum.wrapping_add(u32::from_be_bytes(last));
    }
    sum
}

fn read_u32_at<R: Read + Seek>(reader: &mut R, offset: u64) -> Result<u32, FontError> {
    let mut bytes = [0u8; 4];
    reader.seek(SeekFrom::Start(offset))?;
    reader.read_exact(&mut bytes)?;
    Ok(u32::from_be_bytes(bytes))
}

fn be_u16(bytes: &[u8], at: usize) -> u16 {
    u16::from_be_bytes([bytes[at], bytes[at + 1]])
}

fn be_u32(bytes: &[u8], at: usize) -> u32 {
    u32::from_be_bytes([bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]])
}

#[cfg(test)]
mod tests;
