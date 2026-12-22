//! Fonts built here, glyph by glyph, so that each path below can be worked
//! out by hand from the points that went in.

use std::io::Cursor;

use super::super::tests::{collection, font};
use super::*;

fn words(values: &[u16]) -> Vec<u8> {
    values
        .iter()
        .flat_map(|value| value.to_be_bytes())
        .collect()
}

fn head(long_loca: bool) -> Vec<u8> {
    let mut table = vec![0u8; 54];
    table[18..20].copy_from_slice(&1000u16.to_be_bytes());
    table[50..52].copy_from_slice(&u16::from(long_loca).to_be_bytes());
    table
}

fn hhea(metrics: u16) -> Vec<u8> {
    let mut table = vec![0u8; 36];
    table[34..36].copy_from_slice(&metrics.to_be_bytes());
    table
}

fn maxp(glyphs: u16) -> Vec<u8> {
    let mut table = vec![0u8; 6];
    table[4..6].copy_from_slice(&glyphs.to_be_bytes());
    table
}

fn hmtx(advances: &[u16]) -> Vec<u8> {
    advances
        .iter()
        .flat_map(|advance| [advance.to_be_bytes(), [0, 0]].concat())
        .collect()
}

/// A `cmap` of the given subtables: platform, encoding, bytes.
pub(in super::super) fn cmap(subtables: &[(u16, u16, Vec<u8>)]) -> Vec<u8> {
    let mut table = words(&[0, subtables.len() as u16]);
    let mut at = 4 + 8 * subtables.len() as u32;
    for (platform, encoding, bytes) in subtables {
        table.extend_from_slice(&words(&[*platform, *encoding]));
        table.extend_from_slice(&at.to_be_bytes());
        at += bytes.len() as u32;
    }
    for (_, _, bytes) in subtables {
        table.extend_from_slice(bytes);
    }
    table
}

/// A format 4 subtable: one segment per character, a delta to its glyph.
fn segments(pairs: &[(u16, u16)]) -> Vec<u8> {
    let count = pairs.len() as u16 + 1;
    let mut table = words(&[4, 16 + 8 * count, 0, count * 2, 0, 0, 0]);
    let codes: Vec<u16> = pairs
        .iter()
        .map(|(code, _)| *code)
        .chain([0xffff])
        .collect();
    table.extend_from_slice(&words(&codes));
    table.extend_from_slice(&words(&[0]));
    table.extend_from_slice(&words(&codes));
    let deltas: Vec<u16> = pairs
        .iter()
        .map(|(code, glyph)| glyph.wrapping_sub(*code))
        .chain([1])
        .collect();
    table.extend_from_slice(&words(&deltas));
    table.extend_from_slice(&words(&vec![0; usize::from(count)]));
    table
}

/// A format 12 subtable: first character, last character, first glyph.
pub(in super::super) fn groups(groups: &[(u32, u32, u32)]) -> Vec<u8> {
    let mut table = words(&[12, 0]);
    table.extend_from_slice(&(16 + 12 * groups.len() as u32).to_be_bytes());
    table.extend_from_slice(&0u32.to_be_bytes());
    table.extend_from_slice(&(groups.len() as u32).to_be_bytes());
    for (first, last, glyph) in groups {
        for value in [first, last, glyph] {
            table.extend_from_slice(&value.to_be_bytes());
        }
    }
    table
}

/// `A` and `B` as glyphs 1 and 2.
fn latin() -> Vec<u8> {
    cmap(&[(3, 1, segments(&[(0x41, 1), (0x42, 2)]))])
}

type Point = (i16, i16, bool);

/// A simple glyph, every coordinate written in full.
fn simple(contours: &[&[Point]]) -> Vec<u8> {
    let mut glyph = (contours.len() as i16).to_be_bytes().to_vec();
    glyph.extend_from_slice(&[0u8; 8]);
    let mut points = 0u16;
    for contour in contours {
        points += contour.len() as u16;
        glyph.extend_from_slice(&(points - 1).to_be_bytes());
    }
    glyph.extend_from_slice(&0u16.to_be_bytes());
    let all: Vec<Point> = contours
        .iter()
        .flat_map(|contour| contour.iter().copied())
        .collect();
    glyph.extend(all.iter().map(|point| u8::from(point.2)));
    for axis in [0, 1] {
        let mut last = 0i16;
        for point in &all {
            let value = if axis == 0 { point.0 } else { point.1 };
            glyph.extend_from_slice(&(value - last).to_be_bytes());
            last = value;
        }
    }
    glyph
}

/// A composite glyph: each part a glyph, an offset and maybe a scale.
fn composite(parts: &[(u16, i16, i16, Option<f32>)]) -> Vec<u8> {
    let mut glyph = (-1i16).to_be_bytes().to_vec();
    glyph.extend_from_slice(&[0u8; 8]);
    for (index, (part, dx, dy, scale)) in parts.iter().enumerate() {
        let mut flags = 0x0003u16;
        if index + 1 < parts.len() {
            flags |= 0x0020;
        }
        if scale.is_some() {
            flags |= 0x0008;
        }
        glyph.extend_from_slice(&words(&[flags, *part]));
        glyph.extend_from_slice(&dx.to_be_bytes());
        glyph.extend_from_slice(&dy.to_be_bytes());
        if let Some(scale) = scale {
            glyph.extend_from_slice(&((scale * 16384.0) as i16).to_be_bytes());
        }
    }
    glyph
}

fn truetype_tables(glyphs: &[Vec<u8>], long_loca: bool) -> (Vec<u8>, Vec<u8>) {
    let mut glyf = Vec::new();
    let mut loca = Vec::new();
    let mut place = |at: usize| {
        if long_loca {
            loca.extend_from_slice(&(at as u32).to_be_bytes());
        } else {
            loca.extend_from_slice(&((at / 2) as u16).to_be_bytes());
        }
    };
    for glyph in glyphs {
        place(glyf.len());
        glyf.extend_from_slice(glyph);
        glyf.resize(glyf.len().next_multiple_of(2), 0);
    }
    place(glyf.len());
    (loca, glyf)
}

fn truetype_with(cmap: &[u8], glyphs: &[Vec<u8>], advances: &[u16], long_loca: bool) -> Vec<u8> {
    let (loca, glyf) = truetype_tables(glyphs, long_loca);
    font(&[
        (b"head", &head(long_loca)),
        (b"hhea", &hhea(advances.len() as u16)),
        (b"maxp", &maxp(glyphs.len() as u16)),
        (b"cmap", cmap),
        (b"hmtx", &hmtx(advances)),
        (b"loca", &loca),
        (b"glyf", &glyf),
    ])
}

fn truetype(glyphs: &[Vec<u8>], advances: &[u16]) -> Vec<u8> {
    truetype_with(&latin(), glyphs, advances, false)
}

const TRIANGLE: &[Point] = &[(0, 0, true), (100, 0, true), (50, 80, true)];
const SQUARE: &[Point] = &[(0, 0, true), (0, 10, true), (10, 10, true), (10, 0, true)];

/// `A` a triangle 500 wide, `B` a square 300 wide.
fn shapes() -> Vec<u8> {
    truetype(
        &[Vec::new(), simple(&[TRIANGLE]), simple(&[SQUARE])],
        &[400, 500, 300],
    )
}

fn drawn(bytes: &[u8], text: &str) -> Option<TextOutline> {
    outline_text(&mut Cursor::new(bytes), 0, text).expect("a font that reads")
}

fn path(bytes: &[u8], text: &str) -> String {
    drawn(bytes, text).expect("a text the face draws").path
}

// ── TrueType ─────────────────────────────────────────────────────────

#[test]
fn glyphs_are_set_side_by_side_at_their_advances() {
    let outline = drawn(&shapes(), "AB").expect("both glyphs");
    assert_eq!(
        outline.path,
        "M0 0L100 0L50 -80ZM500 0L500 -10L510 -10L510 0Z"
    );
    assert_eq!(outline.advance, 800);
    assert_eq!(outline.units_per_em, 1000);
}

#[test]
fn control_points_become_quadratic_curves() {
    let arch: &[Point] = &[(0, 0, true), (50, 100, false), (100, 0, true)];
    assert_eq!(
        path(&truetype(&[Vec::new(), simple(&[arch])], &[0, 100]), "A"),
        "M0 0Q50 -100 100 0Z"
    );
    // A contour that opens on a control point starts from its last point.
    let turned: &[Point] = &[(50, 100, false), (100, 0, true), (0, 0, true)];
    assert_eq!(
        path(&truetype(&[Vec::new(), simple(&[turned])], &[0, 100]), "A"),
        "M0 0Q50 -100 100 0Z"
    );
}

#[test]
fn control_points_in_a_row_meet_halfway() {
    let round: &[Point] = &[
        (0, 0, false),
        (100, 0, false),
        (100, 100, false),
        (0, 100, false),
    ];
    assert_eq!(
        path(&truetype(&[Vec::new(), simple(&[round])], &[0, 100]), "A"),
        "M0 -50Q0 0 50 0Q100 0 100 -50Q100 -100 50 -100Q0 -100 0 -50Z"
    );
}

#[test]
fn packed_coordinates_and_repeated_flags_are_read() {
    let mut glyph = 1i16.to_be_bytes().to_vec();
    glyph.extend_from_slice(&[0u8; 8]);
    glyph.extend_from_slice(&words(&[2, 0]));
    // The first point steps by two positive bytes. The next two, one flag
    // repeated, keep its x and step y down by a byte.
    glyph.extend_from_slice(&[0x37, 0x1d, 1]);
    glyph.extend_from_slice(&[10]);
    glyph.extend_from_slice(&[20, 5, 5]);
    assert_eq!(
        path(&truetype(&[Vec::new(), glyph], &[0, 100]), "A"),
        "M10 -20L10 -15L10 -10Z"
    );
}

#[test]
fn a_composite_glyph_places_and_scales_its_parts() {
    let both = composite(&[(1, 10, 20, None), (1, 200, 0, Some(0.5))]);
    let glyphs = [Vec::new(), simple(&[TRIANGLE]), both];
    assert_eq!(
        path(&truetype(&glyphs, &[0, 100, 300]), "B"),
        "M10 -20L110 -20L60 -100ZM200 0L250 0L225 -40Z"
    );

    // Offsets written as single bytes.
    let mut small = (-1i16).to_be_bytes().to_vec();
    small.extend_from_slice(&[0u8; 8]);
    small.extend_from_slice(&words(&[0x0002, 1]));
    small.extend_from_slice(&[0xfb, 7]);
    let glyphs = [Vec::new(), simple(&[TRIANGLE]), small];
    assert_eq!(
        path(&truetype(&glyphs, &[0, 100, 300]), "B"),
        "M-5 -7L95 -7L45 -87Z"
    );
}

#[test]
fn a_composite_glyph_that_holds_itself_is_not_followed_forever() {
    let glyphs = [Vec::new(), composite(&[(1, 0, 0, None)])];
    assert_eq!(drawn(&truetype(&glyphs, &[0, 100]), "A"), None);
    // Nor one whose parts multiply: twenty parts of twenty parts each.
    let glyphs = [
        Vec::new(),
        composite(&[(2, 0, 0, None); 20]),
        composite(&[(3, 0, 0, None); 20]),
        simple(&[TRIANGLE]),
    ];
    assert_eq!(drawn(&truetype(&glyphs, &[0, 100, 100, 100]), "A"), None);
}

#[test]
fn long_glyph_offsets_are_read() {
    let glyphs = [Vec::new(), simple(&[TRIANGLE]), simple(&[SQUARE])];
    let bytes = truetype_with(&latin(), &glyphs, &[400, 500, 300], true);
    assert_eq!(path(&bytes, "B"), "M0 0L0 -10L10 -10L10 0Z");
}

#[test]
fn the_last_advance_stands_for_the_glyphs_after_it() {
    let (loca, glyf) =
        truetype_tables(&[Vec::new(), simple(&[TRIANGLE]), simple(&[SQUARE])], false);
    let bytes = font(&[
        (b"head", &head(false)),
        (b"hhea", &hhea(1)),
        (b"maxp", &maxp(3)),
        (b"cmap", &latin()),
        (b"hmtx", &hmtx(&[700])),
        (b"loca", &loca),
        (b"glyf", &glyf),
    ]);
    assert_eq!(drawn(&bytes, "AB").expect("both glyphs").advance, 1400);
}

// ── Characters ───────────────────────────────────────────────────────

#[test]
fn a_character_past_the_basic_plane_is_found_in_groups() {
    let table = cmap(&[(3, 10, groups(&[(0x41, 0x41, 2), (0x20000, 0x20001, 1)]))]);
    let glyphs = [Vec::new(), simple(&[TRIANGLE]), simple(&[SQUARE])];
    let bytes = truetype_with(&table, &glyphs, &[0, 100, 100], false);
    assert_eq!(path(&bytes, "\u{20000}"), "M0 0L100 0L50 -80Z");
    assert_eq!(path(&bytes, "\u{20001}"), "M0 0L0 -10L10 -10L10 0Z");
    assert_eq!(path(&bytes, "A"), "M0 0L0 -10L10 -10L10 0Z");
    assert_eq!(drawn(&bytes, "\u{20002}"), None);
    assert_eq!(drawn(&bytes, "B"), None);
}

#[test]
fn the_subtable_that_covers_every_plane_is_preferred() {
    let table = cmap(&[
        (3, 1, segments(&[(0x41, 2)])),
        (3, 10, groups(&[(0x41, 0x41, 1)])),
    ]);
    let glyphs = [Vec::new(), simple(&[TRIANGLE]), simple(&[SQUARE])];
    let bytes = truetype_with(&table, &glyphs, &[0, 100, 100], false);
    assert_eq!(path(&bytes, "A"), "M0 0L100 0L50 -80Z");
}

#[test]
fn a_segment_may_list_its_glyphs() {
    // One segment, A to C, its glyphs in an array after the segments: the
    // offset to it is counted from where the offset itself is stored.
    let mut table = words(&[4, 0, 0, 4, 0, 0, 0]);
    table.extend_from_slice(&words(&[0x43, 0xffff, 0, 0x41, 0xffff, 0, 1, 4, 0]));
    table.extend_from_slice(&words(&[2, 0, 1]));
    let glyphs = [Vec::new(), simple(&[TRIANGLE]), simple(&[SQUARE])];
    let bytes = truetype_with(&cmap(&[(0, 3, table)]), &glyphs, &[0, 100, 100], false);
    assert_eq!(path(&bytes, "A"), "M0 0L0 -10L10 -10L10 0Z");
    assert_eq!(path(&bytes, "C"), "M0 0L100 0L50 -80Z");
    assert_eq!(drawn(&bytes, "B"), None);
}

#[test]
fn any_encoding_of_the_unicode_platform_is_read() {
    let glyphs = [Vec::new(), simple(&[TRIANGLE])];
    for encoding in [0, 1, 3, 4] {
        let table = cmap(&[(0, encoding, groups(&[(0x41, 0x41, 1)]))]);
        let bytes = truetype_with(&table, &glyphs, &[0, 100], false);
        assert_eq!(
            path(&bytes, "A"),
            "M0 0L100 0L50 -80Z",
            "encoding {encoding}"
        );
        let table = cmap(&[(0, encoding, segments(&[(0x41, 1)]))]);
        let bytes = truetype_with(&table, &glyphs, &[0, 100], false);
        assert_eq!(
            path(&bytes, "A"),
            "M0 0L100 0L50 -80Z",
            "encoding {encoding}"
        );
    }
}

#[test]
fn a_symbol_encoding_is_not_read_as_characters() {
    let table = cmap(&[(3, 0, segments(&[(0x41, 1)]))]);
    let glyphs = [Vec::new(), simple(&[TRIANGLE])];
    let bytes = truetype_with(&table, &glyphs, &[0, 100], false);
    assert_eq!(drawn(&bytes, "A"), None);
}

#[test]
fn a_text_the_face_cannot_draw_whole_is_not_drawn() {
    let bytes = shapes();
    assert_eq!(drawn(&bytes, "AC"), None);
    assert_eq!(drawn(&bytes, ""), None);
    assert_eq!(drawn(&bytes, &"A".repeat(MAX_OUTLINE_CHARS + 1)), None);
    assert!(drawn(&bytes, &"A".repeat(MAX_OUTLINE_CHARS)).is_some());
    // A glyph the character map names and the face does not have.
    let table = cmap(&[(3, 1, segments(&[(0x41, 9)]))]);
    let glyphs = [Vec::new(), simple(&[TRIANGLE])];
    assert_eq!(
        drawn(&truetype_with(&table, &glyphs, &[0, 100], false), "A"),
        None
    );
}

#[test]
fn a_space_the_face_has_no_glyph_for_is_a_gap() {
    let outline = drawn(&shapes(), "A B").expect("a gap");
    assert_eq!(
        outline.path,
        "M0 0L100 0L50 -80ZM750 0L750 -10L760 -10L760 0Z"
    );
    assert_eq!(outline.advance, 1050);
}

#[test]
fn characters_are_set_apart_by_the_tracking() {
    // A tenth of an em, 100 units, after each character.
    let outline = outline_text_tracked(&mut Cursor::new(shapes()), 0, "AB", 100)
        .expect("a font that reads")
        .expect("both glyphs");
    assert_eq!(
        outline.path,
        "M0 0L100 0L50 -80ZM600 0L600 -10L610 -10L610 0Z"
    );
    assert_eq!(outline.advance, 1000);
}

#[test]
fn a_tracking_that_draws_together_never_goes_backwards() {
    // The most there is, an em: more than either glyph is wide.
    let outline = outline_text_tracked(&mut Cursor::new(shapes()), 0, "AB", -5000)
        .expect("a font that reads")
        .expect("both glyphs");
    assert_eq!(outline.path, "M0 0L100 0L50 -80ZM0 0L0 -10L10 -10L10 0Z");
    assert_eq!(outline.advance, 0);
}

fn covered(bytes: &[u8], samples: &[&str]) -> Vec<bool> {
    let mut reader = Cursor::new(bytes);
    let file_len = bytes.len() as u64;
    let offsets = face_offsets(&mut reader, file_len).expect("a font");
    let tables = read_directory(&mut reader, offsets[0], file_len).expect("its tables");
    covers(&mut reader, &tables, samples).expect("a font that reads")
}

#[test]
fn a_sample_is_covered_when_every_character_has_a_glyph() {
    assert_eq!(
        covered(&shapes(), &["A", "AB", "ABC", "C", ""]),
        [true, true, false, false, true]
    );
}

#[test]
fn a_character_mapped_to_the_missing_glyph_is_not_covered() {
    let table = cmap(&[(3, 1, segments(&[(0x41, 1), (0x42, 0)]))]);
    let bytes = truetype_with(
        &table,
        &[Vec::new(), simple(&[TRIANGLE])],
        &[400, 500],
        false,
    );
    assert_eq!(covered(&bytes, &["A", "B"]), [true, false]);
}

#[test]
fn a_face_without_a_readable_character_map_covers_nothing() {
    let symbol = cmap(&[(3, 0, segments(&[(0x41, 1)]))]);
    let bytes = truetype_with(
        &symbol,
        &[Vec::new(), simple(&[TRIANGLE])],
        &[400, 500],
        false,
    );
    assert_eq!(covered(&bytes, &["A", "B"]), [false, false]);
    let none = font(&[(b"head", &head(false))]);
    assert_eq!(covered(&none, &["A"]), [false]);
}

#[test]
fn a_face_of_a_collection_is_drawn_by_its_index() {
    let (loca, glyf) = truetype_tables(&[Vec::new(), simple(&[TRIANGLE])], false);
    let (other_loca, other_glyf) = truetype_tables(&[Vec::new(), simple(&[SQUARE])], false);
    let (head, hhea, maxp, cmap, hmtx) = (head(false), hhea(2), maxp(2), latin(), hmtx(&[0, 100]));
    let face = |loca: &'_ [u8], glyf: &'_ [u8]| -> Vec<(&'static [u8; 4], Vec<u8>)> {
        vec![
            (b"head", head.clone()),
            (b"hhea", hhea.clone()),
            (b"maxp", maxp.clone()),
            (b"cmap", cmap.clone()),
            (b"hmtx", hmtx.clone()),
            (b"loca", loca.to_vec()),
            (b"glyf", glyf.to_vec()),
        ]
    };
    let (first, second) = (face(&loca, &glyf), face(&other_loca, &other_glyf));
    fn borrowed<'a>(face: &'a [(&'static [u8; 4], Vec<u8>)]) -> Vec<(&'static [u8; 4], &'a [u8])> {
        face.iter()
            .map(|(tag, data)| (*tag, data.as_slice()))
            .collect()
    }
    let bytes = collection(&[borrowed(&first), borrowed(&second)]);
    let draw = |index: u32| outline_text(&mut Cursor::new(&bytes), index, "A");
    assert_eq!(draw(0).unwrap().unwrap().path, "M0 0L100 0L50 -80Z");
    assert_eq!(draw(1).unwrap().unwrap().path, "M0 0L0 -10L10 -10L10 0Z");
    assert!(matches!(draw(2), Err(FontError::NoSuchFace(2))));
}

// ── CFF ──────────────────────────────────────────────────────────────

/// A number as a glyph program writes it.
fn number(value: i32) -> Vec<u8> {
    if (-107..=107).contains(&value) {
        vec![(value + 139) as u8]
    } else {
        [vec![28], (value as i16).to_be_bytes().to_vec()].concat()
    }
}

/// A glyph program: operands, then the operator they are for.
fn program(steps: &[(&[i32], &[u8])]) -> Vec<u8> {
    let mut bytes = Vec::new();
    for (operands, operator) in steps {
        for operand in *operands {
            bytes.extend_from_slice(&number(*operand));
        }
        bytes.extend_from_slice(operator);
    }
    bytes
}

fn index(objects: &[Vec<u8>]) -> Vec<u8> {
    let mut bytes = (objects.len() as u16).to_be_bytes().to_vec();
    if objects.is_empty() {
        return bytes;
    }
    bytes.push(2);
    let mut at = 1u16;
    bytes.extend_from_slice(&at.to_be_bytes());
    for object in objects {
        at += object.len() as u16;
        bytes.extend_from_slice(&at.to_be_bytes());
    }
    for object in objects {
        bytes.extend_from_slice(object);
    }
    bytes
}

/// A DICT operand of a fixed length, so that offsets can be worked out
/// before the tables they point at are written.
fn long(value: usize) -> Vec<u8> {
    [vec![29], (value as u32).to_be_bytes().to_vec()].concat()
}

/// A Private DICT with nothing but the offset of its subroutines, and
/// the subroutines after it.
fn private_with(locals: &[Vec<u8>]) -> Vec<u8> {
    [long(6), vec![19], index(locals)].concat()
}

/// A `CFF ` table of one font dictionary. `extra` goes into the Top DICT.
fn cff_with(
    programs: &[Vec<u8>],
    globals: &[Vec<u8>],
    locals: &[Vec<u8>],
    extra: &[u8],
) -> Vec<u8> {
    let start = [vec![1, 0, 4, 1], index(&[b"T".to_vec()])].concat();
    let rest = [index(&[]), index(globals)].concat();
    let top_length = 6 + 11 + extra.len();
    let programs_at = start.len() + 2 + 1 + 4 + top_length + rest.len();
    let programs = index(programs);
    let private_at = programs_at + programs.len();
    let top = [
        long(programs_at),
        vec![17],
        long(6),
        long(private_at),
        vec![18],
        extra.to_vec(),
    ]
    .concat();
    assert_eq!(top.len(), top_length);
    [start, index(&[top]), rest, programs, private_with(locals)].concat()
}

fn cff(programs: &[Vec<u8>], globals: &[Vec<u8>], locals: &[Vec<u8>]) -> Vec<u8> {
    cff_with(programs, globals, locals, &[])
}

/// A CID-keyed `CFF ` table: `select` says which of `fonts` a glyph goes
/// by, and each has its own subroutines.
fn cid(programs: &[Vec<u8>], select: &[u8], fonts: &[Vec<Vec<u8>>]) -> Vec<u8> {
    let start = [vec![1, 0, 4, 1], index(&[b"T".to_vec()])].concat();
    let rest = [index(&[]), index(&[])].concat();
    let top_length = 6 + 7 + 7;
    let programs_at = start.len() + 2 + 1 + 4 + top_length + rest.len();
    let programs = index(programs);
    let select_at = programs_at + programs.len();
    let mut privates = Vec::new();
    let mut dicts = Vec::new();
    for locals in fonts {
        let at = select_at + select.len() + privates.len();
        dicts.push([long(6), long(at), vec![18]].concat());
        privates.extend_from_slice(&private_with(locals));
    }
    let array_at = select_at + select.len() + privates.len();
    let top = [
        long(programs_at),
        vec![17],
        long(array_at),
        vec![12, 36],
        long(select_at),
        vec![12, 37],
    ]
    .concat();
    assert_eq!(top.len(), top_length);
    [
        start,
        index(&[top]),
        rest,
        programs,
        select.to_vec(),
        privates,
        index(&dicts),
    ]
    .concat()
}

fn opentype(cff: &[u8], glyphs: u16) -> Vec<u8> {
    font(&[
        (b"head", &head(false)),
        (b"hhea", &hhea(glyphs)),
        (b"maxp", &maxp(glyphs)),
        (b"cmap", &latin()),
        (b"hmtx", &hmtx(&vec![100; usize::from(glyphs)])),
        (b"CFF ", cff),
    ])
}

const END: (&[i32], &[u8]) = (&[], &[14]);

/// `A` drawn by `steps`, in a face with no subroutines.
fn charstring(steps: &[(&[i32], &[u8])]) -> Vec<u8> {
    opentype(&cff(&[program(&[END]), program(steps)], &[], &[]), 2)
}

#[test]
fn lines_and_curves_step_from_the_point_before() {
    let bytes = charstring(&[
        // The glyph's width comes first, under the first operator's own.
        (&[500, 100, 50], &[21]),
        (&[10, 20], &[5]),
        (&[30, 40], &[6]),
        (&[5, 6], &[7]),
        (&[1, 2, 3, 4, 5, 6], &[8]),
        END,
    ]);
    let outline = drawn(&bytes, "A").expect("a glyph");
    assert_eq!(
        outline.path,
        "M100 -50L110 -70L140 -70L140 -110L140 -115L146 -115C147 -117 150 -121 155 -127Z"
    );
    assert_eq!(outline.advance, 100);
}

#[test]
fn the_shorthand_curves_are_drawn() {
    let bytes = charstring(&[
        (&[0, 0], &[21]),
        (&[1, 10, 20, 30, 40], &[27]),
        (&[2, 10, 20, 30, 40], &[26]),
        (&[10, 20, 30, 40], &[31]),
        (&[10, 20, 30, 40, 5], &[30]),
        (&[1, 1, 1, 1, 1, 1, 10, 10], &[24]),
        (&[10, 10, 1, 1, 1, 1, 1, 1], &[25]),
        END,
    ]);
    assert_eq!(
        path(&bytes, "A"),
        "M0 0C10 -1 30 -31 70 -31C72 -41 92 -71 92 -111C102 -111 122 -141 122 -181\
         C122 -191 142 -221 182 -226C183 -227 184 -228 185 -229L195 -239L205 -249\
         C206 -250 207 -251 208 -252Z"
    );
}

#[test]
fn a_flex_is_drawn_as_its_two_curves() {
    let bytes = charstring(&[
        (&[0, 0], &[21]),
        (&[10, 20, 5, 30, 30, 20, 10], &[12, 34]),
        (&[1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 50], &[12, 35]),
        (&[10, 5, 10, 5, 10, 10, 10, -5, 10], &[12, 36]),
        (&[10, 0, 10, 0, 10, 0, 10, 0, 10, 0, 7], &[12, 37]),
        END,
    ]);
    assert_eq!(
        path(&bytes, "A"),
        "M0 0C10 0 30 -5 60 -5C90 -5 110 0 120 0C121 -1 122 -2 123 -3C125 -5 127 -7 129 -9\
         C139 -14 149 -19 159 -19C169 -19 179 -14 189 -9C199 -9 209 -9 219 -9\
         C229 -9 239 -9 246 -9Z"
    );
}

#[test]
fn a_contour_left_open_is_closed_by_the_next_move() {
    let bytes = charstring(&[
        (&[0, 0], &[21]),
        (&[10, 0], &[5]),
        (&[5], &[22]),
        (&[0, 10], &[5]),
        (&[5], &[4]),
        (&[10, 0], &[5]),
        END,
    ]);
    assert_eq!(path(&bytes, "A"), "M0 0L10 0ZM15 0L15 -10ZM15 -15L25 -15Z");
}

#[test]
fn a_fraction_is_rounded_to_a_unit() {
    let bytes = opentype(
        &cff(
            &[
                program(&[END]),
                vec![255, 0, 1, 0x80, 0, 255, 0, 2, 0x80, 0, 21, 14],
            ],
            &[],
            &[],
        ),
        2,
    );
    assert_eq!(path(&bytes, "A"), "M2 -3Z");
}

#[test]
fn hints_are_stepped_over_and_subroutines_followed() {
    let glyph = [
        program(&[(&[400, 10, 20, 30, 40], &[18])]),
        // Two stems above, a third on the stack: a mask of one byte. The
        // byte is the operator that ends a glyph, were it read as one.
        program(&[(&[5, 6], &[19, 14])]),
        program(&[
            (&[10, 20], &[21]),
            (&[-107], &[10]),
            (&[-107], &[29]),
            // A subroutine works on what its caller stacked.
            (&[3, 4, -106], &[10]),
            (&[], &[20, 14]),
            END,
        ]),
    ]
    .concat();
    let locals = [
        program(&[(&[5, 0], &[5]), (&[], &[11])]),
        program(&[(&[], &[5]), (&[], &[11])]),
    ];
    // No return: a subroutine that runs out goes back to its caller.
    let globals = [program(&[(&[0, 7], &[5])])];
    let bytes = opentype(&cff(&[program(&[END]), glyph], &globals, &locals), 2);
    assert_eq!(path(&bytes, "A"), "M10 -20L15 -20L15 -27L18 -31Z");
}

#[test]
fn a_glyph_may_end_inside_a_subroutine() {
    let glyph = program(&[(&[0, 0], &[21]), (&[-107], &[10]), (&[9, 9], &[5]), END]);
    let locals = [program(&[(&[1, 1], &[5]), END])];
    let bytes = opentype(&cff(&[program(&[END]), glyph], &[], &locals), 2);
    assert_eq!(path(&bytes, "A"), "M0 0L1 -1Z");
}

#[test]
fn a_cid_keyed_face_takes_each_glyphs_own_subroutines() {
    let glyph = program(&[(&[0, 0], &[21]), (&[-107], &[10]), END]);
    let programs = [program(&[END]), glyph.clone(), glyph];
    let fonts = [
        vec![program(&[(&[1, 0], &[5]), (&[], &[11])])],
        vec![program(&[(&[0, 2], &[5]), (&[], &[11])])],
    ];
    // Ranges: glyphs 0 and 1 go by the first dictionary, glyph 2 by the
    // second, and 3 is one past the end.
    let ranges = [3, 0, 2, 0, 0, 0, 0, 2, 1, 0, 3];
    let bytes = opentype(&cid(&programs, &ranges, &fonts), 3);
    assert_eq!(path(&bytes, "AB"), "M0 0L1 0ZM100 0L100 -2Z");
    // The same, a dictionary per glyph.
    let bytes = opentype(&cid(&programs, &[0, 0, 0, 1], &fonts), 3);
    assert_eq!(path(&bytes, "AB"), "M0 0L1 0ZM100 0L100 -2Z");
}

#[test]
fn a_glyph_program_this_does_not_read_is_not_drawn() {
    // An arithmetic operator.
    let bytes = charstring(&[(&[0, 0], &[21]), (&[1, 2], &[12, 10]), END]);
    assert_eq!(drawn(&bytes, "A"), None);
    // A reserved one.
    assert_eq!(drawn(&charstring(&[(&[0, 0], &[2]), END]), "A"), None);
    // A subroutine the face does not have.
    assert_eq!(drawn(&charstring(&[(&[5], &[10]), END]), "A"), None);
    // Type 1 programs, which the Top DICT declares.
    let old = cff_with(&[program(&[END]), program(&[END])], &[], &[], &[140, 12, 6]);
    assert_eq!(drawn(&opentype(&old, 2), "A"), None);
}

#[test]
fn a_glyph_program_is_cut_short_rather_than_trusted() {
    // A subroutine that calls itself.
    let glyph = program(&[(&[0, 0], &[21]), (&[-107], &[10]), END]);
    let locals = [program(&[(&[-107], &[10])])];
    let bytes = opentype(&cff(&[program(&[END]), glyph], &[], &locals), 2);
    assert_eq!(drawn(&bytes, "A"), None);
    // More operands than a program may stack.
    let many = vec![1i32; MAX_STACK + 1];
    assert_eq!(drawn(&charstring(&[(&many, &[5]), END]), "A"), None);
    // A program that is not long, run more times than the budget allows:
    // nine subroutines, each calling the next forty times.
    let mut locals = Vec::new();
    for depth in 0..9 {
        locals.push(program(&[(&[depth - 106], &[10])]).repeat(40));
    }
    locals.push(program(&[(&[1, 1], &[5])]));
    let glyph = program(&[(&[0, 0], &[21]), (&[-107], &[10]), END]);
    let bytes = opentype(&cff(&[program(&[END]), glyph], &[], &locals), 2);
    assert_eq!(drawn(&bytes, "A"), None);
}

// ── Files that lie ───────────────────────────────────────────────────

/// Draw from every prefix of `bytes` and from `bytes` with each byte in
/// turn overwritten: whatever comes back, nothing panics and nothing
/// hangs.
fn survives_damage(bytes: &[u8], text: &str) {
    for cut in 0..bytes.len() {
        let _ = outline_text(&mut Cursor::new(&bytes[..cut]), 0, text);
    }
    for at in 0..bytes.len() {
        for value in [0x00, 0x7f, 0xff] {
            let mut damaged = bytes.to_vec();
            damaged[at] = value;
            let _ = outline_text(&mut Cursor::new(&damaged), 0, text);
        }
    }
}

#[test]
fn a_damaged_truetype_font_is_refused_not_trusted() {
    let both = composite(&[(1, 10, 20, None), (1, 200, 0, Some(0.5))]);
    let arch: &[Point] = &[(0, 0, false), (50, 100, false), (100, 0, true)];
    let glyphs = [Vec::new(), simple(&[TRIANGLE, arch]), both];
    survives_damage(&truetype(&glyphs, &[0, 100, 300]), "AB");
    let table = cmap(&[(3, 10, groups(&[(0x41, 0x42, 1)]))]);
    survives_damage(&truetype_with(&table, &glyphs, &[0, 100, 300], true), "AB");
}

#[test]
fn a_damaged_cff_font_is_refused_not_trusted() {
    let glyph = program(&[
        (&[400, 10, 20], &[18]),
        (&[0, 0], &[21]),
        (&[-107], &[10]),
        (&[-107], &[29]),
        (&[10, 20, 30, 40, 5], &[30]),
        END,
    ]);
    let locals = [program(&[(&[5, 0], &[5]), (&[], &[11])])];
    let globals = [program(&[(&[0, 7], &[5])])];
    survives_damage(
        &opentype(
            &cff(&[program(&[END]), glyph.clone()], &globals, &locals),
            2,
        ),
        "A",
    );
    let programs = [program(&[END]), glyph.clone(), glyph];
    let fonts = [locals.to_vec(), locals.to_vec()];
    let ranges = [3, 0, 2, 0, 0, 0, 0, 2, 1, 0, 3];
    survives_damage(&opentype(&cid(&programs, &ranges, &fonts), 3), "AB");
}
