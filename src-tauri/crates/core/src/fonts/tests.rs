//! Fonts built here, table by table: no real font is needed to say what a
//! `name` table holds, and none ships with the tests.

use std::io::Cursor;

use super::*;

/// A `name` record: platform, encoding, language, name id, bytes.
type Name = (u16, u16, u16, u16, Vec<u8>);

fn utf16(text: &str) -> Vec<u8> {
    text.encode_utf16().flat_map(u16::to_be_bytes).collect()
}

/// A Windows-platform name in `language`.
fn win(language: u16, id: u16, text: &str) -> Name {
    (3, 1, language, id, utf16(text))
}

fn name_table(names: &[Name]) -> Vec<u8> {
    let mut records = Vec::new();
    let mut storage = Vec::new();
    for (platform, encoding, language, id, bytes) in names {
        for value in [
            *platform,
            *encoding,
            *language,
            *id,
            bytes.len() as u16,
            storage.len() as u16,
        ] {
            records.extend_from_slice(&value.to_be_bytes());
        }
        storage.extend_from_slice(bytes);
    }
    let mut table = Vec::new();
    table.extend_from_slice(&0u16.to_be_bytes());
    table.extend_from_slice(&(names.len() as u16).to_be_bytes());
    table.extend_from_slice(&(6 + records.len() as u16).to_be_bytes());
    table.extend_from_slice(&records);
    table.extend_from_slice(&storage);
    table
}

fn os2(weight: u16, width: u16, selection: u16) -> Vec<u8> {
    let mut table = vec![0u8; 64];
    table[4..6].copy_from_slice(&weight.to_be_bytes());
    table[6..8].copy_from_slice(&width.to_be_bytes());
    table[62..64].copy_from_slice(&selection.to_be_bytes());
    table
}

fn head(mac_style: u16) -> Vec<u8> {
    let mut table = vec![0u8; 54];
    table[8..12].copy_from_slice(&0xdead_beefu32.to_be_bytes());
    table[44..46].copy_from_slice(&mac_style.to_be_bytes());
    table
}

fn fvar(min: u16, max: u16) -> Vec<u8> {
    let mut table = vec![0u8; 16 + 20];
    table[4..6].copy_from_slice(&16u16.to_be_bytes());
    table[8..10].copy_from_slice(&1u16.to_be_bytes());
    table[10..12].copy_from_slice(&20u16.to_be_bytes());
    table[16..20].copy_from_slice(b"wght");
    table[20..22].copy_from_slice(&min.to_be_bytes());
    table[24..26].copy_from_slice(&400u16.to_be_bytes());
    table[28..30].copy_from_slice(&max.to_be_bytes());
    table
}

/// The table directory of one face, its tables' data placed at `offsets`.
fn directory(tables: &[(&[u8; 4], &[u8])], offsets: &[u32]) -> Vec<u8> {
    let mut out = Vec::new();
    out.extend_from_slice(&SFNT_TRUETYPE.to_be_bytes());
    out.extend_from_slice(&(tables.len() as u16).to_be_bytes());
    out.extend_from_slice(&[0u8; 6]);
    for ((tag, data), offset) in tables.iter().zip(offsets) {
        out.extend_from_slice(*tag);
        out.extend_from_slice(&checksum(data).to_be_bytes());
        out.extend_from_slice(&offset.to_be_bytes());
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    }
    out
}

/// A font file of one face.
pub(super) fn font(tables: &[(&[u8; 4], &[u8])]) -> Vec<u8> {
    let mut at = 12 + 16 * tables.len() as u32;
    let mut offsets = Vec::new();
    for (_, data) in tables {
        offsets.push(at);
        at += pad4(data.len() as u32);
    }
    let mut out = directory(tables, &offsets);
    for (_, data) in tables {
        out.extend_from_slice(data);
        out.resize(out.len().next_multiple_of(4), 0);
    }
    out
}

/// A collection: each face has its own directory, and the table data of
/// all of them follows, a face's tables in the order it lists them.
pub(super) fn collection(faces: &[Vec<(&[u8; 4], &[u8])>]) -> Vec<u8> {
    let header = 12 + 4 * faces.len() as u32;
    let directories: u32 = faces.iter().map(|face| 12 + 16 * face.len() as u32).sum();
    let mut data_at = header + directories;
    let mut directory_at = header;
    let mut out = Vec::new();
    out.extend_from_slice(b"ttcf");
    out.extend_from_slice(&0x0001_0000u32.to_be_bytes());
    out.extend_from_slice(&(faces.len() as u32).to_be_bytes());
    let mut directories = Vec::new();
    let mut data = Vec::new();
    for face in faces {
        out.extend_from_slice(&directory_at.to_be_bytes());
        directory_at += 12 + 16 * face.len() as u32;
        let mut offsets = Vec::new();
        for (_, table) in face {
            offsets.push(data_at);
            data.extend_from_slice(table);
            data.resize(data.len().next_multiple_of(4), 0);
            data_at += pad4(table.len() as u32);
        }
        directories.extend_from_slice(&directory(face, &offsets));
    }
    out.extend_from_slice(&directories);
    out.extend_from_slice(&data);
    out
}

fn faces(bytes: &[u8]) -> Vec<FaceInfo> {
    read_faces(&mut Cursor::new(bytes)).expect("a font")
}

fn named(names: &[Name]) -> FaceInfo {
    let table = name_table(names);
    faces(&font(&[(b"name", &table)])).remove(0)
}

#[test]
fn the_english_name_is_shown_and_the_others_are_kept_for_the_search() {
    let face = named(&[
        win(0x0404, 1, "紙燈籠體"),
        win(0x0409, 1, "Paper Lantern"),
        win(0x0411, 1, "かみちょうちん"),
        win(0x0409, 2, "Regular"),
    ]);
    assert_eq!(face.family, "Paper Lantern");
    assert_eq!(face.style, "Regular");
    assert_eq!(
        face.localized,
        vec![
            LocalizedName {
                lang: "zh-TW".into(),
                name: "紙燈籠體".into()
            },
            LocalizedName {
                lang: "ja".into(),
                name: "かみちょうちん".into()
            },
        ]
    );
}

#[test]
fn a_font_with_no_english_name_is_listed_under_the_one_it_has() {
    let face = named(&[win(0x0404, 1, "紙燈籠體")]);
    assert_eq!(face.family, "紙燈籠體");
    assert!(face.localized.is_empty());
}

#[test]
fn the_typographic_family_groups_the_weights() {
    let face = named(&[
        win(0x0409, 1, "Paper Lantern Thin"),
        win(0x0409, 2, "Regular"),
        win(0x0409, 16, "Paper Lantern"),
        win(0x0409, 17, "Thin"),
    ]);
    assert_eq!(face.family, "Paper Lantern");
    assert_eq!(face.style, "Thin");
}

#[test]
fn a_name_repeated_in_another_language_is_listed_once() {
    let face = named(&[
        win(0x0409, 1, "Paper Lantern"),
        win(0x040c, 1, "Paper Lantern"),
        win(0x0407, 1, "Papierlaterne"),
    ]);
    assert_eq!(face.localized.len(), 1);
    assert_eq!(face.localized[0].name, "Papierlaterne");
    assert_eq!(face.localized[0].lang, "");
}

#[test]
fn a_macintosh_name_is_read_in_its_own_encoding() {
    let (big5, _, _) = encoding_rs::BIG5.encode("紙燈籠體");
    let face = named(&[
        (1, 0, 0, 1, b"Paper Lantern".to_vec()),
        (1, 2, 19, 1, big5.into_owned()),
    ]);
    assert_eq!(face.family, "Paper Lantern");
    assert_eq!(face.localized[0].name, "紙燈籠體");
    assert_eq!(face.localized[0].lang, "zh-TW");
}

#[test]
fn bytes_mislabelled_as_mac_roman_are_not_shown_as_accents() {
    // Shift_JIS stored under the Roman encoding, as old Japanese fonts do.
    let (shift_jis, _, _) = encoding_rs::SHIFT_JIS.encode("かみ");
    let table = name_table(&[(1, 0, 0, 1, shift_jis.into_owned())]);
    assert!(faces(&font(&[(b"name", &table)])).is_empty());
}

#[test]
fn a_name_with_a_control_character_or_no_text_is_refused() {
    let table = name_table(&[win(0x0409, 1, "Paper\u{7}Lantern"), win(0x0404, 1, "  ")]);
    assert!(faces(&font(&[(b"name", &table)])).is_empty());
}

#[test]
fn weight_width_and_slant_come_from_os2() {
    let names = name_table(&[win(0x0409, 1, "Paper Lantern")]);
    let face = faces(&font(&[(b"OS/2", &os2(700, 3, 0x0001)), (b"name", &names)])).remove(0);
    assert_eq!((face.weight, face.width, face.italic), (700, 3, true));

    let oblique = faces(&font(&[(b"OS/2", &os2(300, 5, 0x0200)), (b"name", &names)])).remove(0);
    assert_eq!((oblique.weight, oblique.italic), (300, true));

    // A weight on the old 1 to 9 scale, and values out of range.
    let old = faces(&font(&[(b"OS/2", &os2(7, 0, 0)), (b"name", &names)])).remove(0);
    assert_eq!((old.weight, old.width), (700, 5));
    let wild = faces(&font(&[(b"OS/2", &os2(40_000, 5, 0)), (b"name", &names)])).remove(0);
    assert_eq!(wild.weight, 1000);
}

#[test]
fn a_weight_nobody_set_is_read_from_the_style_name() {
    let styled = |weight: u16, style: &str| {
        let names = name_table(&[win(0x0409, 1, "Paper Lantern"), win(0x0409, 2, style)]);
        faces(&font(&[(b"OS/2", &os2(weight, 5, 0)), (b"name", &names)]))
            .remove(0)
            .weight
    };
    // A family whose every face says 400.
    for (style, weight) in [
        ("Light", 300),
        ("Regular", 400),
        ("Bold", 700),
        ("Demibold", 600),
        ("Semi Bold", 600),
        ("Extra Light", 200),
        ("Ultra-Bold Italic", 800),
        ("Heavy", 900),
        ("Medium", 500),
        ("W6", 600),
        ("Condensed", 400),
        ("W12", 400),
    ] {
        assert_eq!(styled(400, style), weight, "{style}");
    }
    // A weight that was set is believed over the name.
    assert_eq!(styled(600, "Bold"), 600);
    assert_eq!(styled(300, "Regular"), 300);
    // Two faces sharing an odd weight are told apart by their names.
    assert_eq!(styled(250, "Thin"), 100);
    assert_eq!(styled(250, "ExtraLight"), 200);
    assert_eq!(styled(250, "Regular"), 250);
    // The old scale is not an odd weight.
    assert_eq!(styled(7, "Light"), 700);
}

#[test]
fn a_face_states_the_writings_it_sets_and_how_it_looks() {
    use super::outline::tests::{cmap, groups};
    let names = name_table(&[win(0x0409, 1, "Paper Lantern"), win(0x0404, 1, "紙燈黑體")]);
    let chinese: Vec<(u32, u32, u32)> = "Aaegnz的我你們這麼嗎啊妳體灣裡ㄅㄆㄇ"
        .chars()
        .map(|ch| (u32::from(ch), u32::from(ch), 1))
        .collect();
    let mut sorted = chinese;
    sorted.sort_unstable();
    let table = cmap(&[(3, 10, groups(&sorted))]);
    let face = faces(&font(&[
        (b"OS/2", &os2(400, 5, 0)),
        (b"cmap", &table),
        (b"name", &names),
    ]))
    .remove(0);
    assert_eq!(
        face.coverage,
        Coverage {
            latin: true,
            hant: true,
            bopomofo: true,
            ..Coverage::default()
        }
    );
    assert_eq!(face.coverage.script(), FontScript::Chinese);
    assert_eq!(face.shape, FontShape::Sans);

    // No character map: nothing covered, and the name still says the look.
    let bare = faces(&font(&[(b"name", &names)])).remove(0);
    assert_eq!(bare.coverage, Coverage::default());
    assert_eq!(bare.shape, FontShape::Sans);
}

#[test]
fn a_font_without_os2_falls_back_on_the_head_table() {
    let names = name_table(&[win(0x0409, 1, "Paper Lantern")]);
    let face = faces(&font(&[(b"head", &head(0b11)), (b"name", &names)])).remove(0);
    assert_eq!((face.weight, face.italic), (700, true));
    let plain = faces(&font(&[(b"name", &names)])).remove(0);
    assert_eq!((plain.weight, plain.width, plain.italic), (400, 5, false));
}

#[test]
fn a_slant_stated_only_in_head_or_in_the_style_name_is_still_a_slant() {
    let names = name_table(&[
        win(0x0409, 1, "Paper Lantern"),
        win(0x0409, 2, "Thin Italic"),
    ]);
    let upright = os2(200, 5, 0);
    let by_name = faces(&font(&[(b"OS/2", &upright), (b"name", &names)])).remove(0);
    assert_eq!((by_name.weight, by_name.italic), (200, true));

    let plain = name_table(&[win(0x0409, 1, "Paper Lantern")]);
    let by_head = faces(&font(&[
        (b"OS/2", &upright),
        (b"head", &head(0b11)),
        (b"name", &plain),
    ]))
    .remove(0);
    // The slant is taken from `head`; the weight stays the one `OS/2` gives.
    assert_eq!((by_head.weight, by_head.italic), (200, true));
}

#[test]
fn a_variable_font_states_the_range_of_its_weight_axis() {
    let names = name_table(&[win(0x0409, 1, "Paper Lantern")]);
    let face = faces(&font(&[(b"fvar", &fvar(100, 900)), (b"name", &names)])).remove(0);
    assert_eq!(face.weight_axis, Some((100, 900)));
    let flat = faces(&font(&[(b"fvar", &fvar(400, 400)), (b"name", &names)])).remove(0);
    assert_eq!(flat.weight_axis, None);
}

#[test]
fn a_single_font_is_extracted_as_it_is() {
    let names = name_table(&[win(0x0409, 1, "Paper Lantern")]);
    let bytes = font(&[(b"head", &head(0)), (b"name", &names)]);
    let face = faces(&bytes).remove(0);
    assert_eq!(face.size, bytes.len() as u64);
    let out = extract_face(&mut Cursor::new(&bytes), 0, 1 << 20).expect("the face");
    assert_eq!(out, bytes);
}

#[test]
fn a_face_of_a_collection_is_extracted_as_a_font_of_its_own() {
    let shared = vec![7u8; 37];
    let first = name_table(&[win(0x0409, 1, "Paper Lantern")]);
    let second = name_table(&[
        win(0x0409, 1, "Paper Lantern Mono"),
        win(0x0404, 1, "紙燈籠等寬"),
    ]);
    let head = head(0);
    let bold = os2(700, 5, 0);
    let bytes = collection(&[
        vec![(b"glyf", &shared), (b"head", &head), (b"name", &first)],
        vec![
            (b"OS/2", &bold),
            (b"glyf", &shared),
            (b"head", &head),
            (b"name", &second),
        ],
    ]);

    let listed = faces(&bytes);
    assert_eq!(listed.len(), 2);
    assert_eq!(listed[0].family, "Paper Lantern");
    assert_eq!((listed[1].index, listed[1].weight), (1, 700));
    assert_eq!(listed[1].family, "Paper Lantern Mono");

    let out = extract_face(&mut Cursor::new(&bytes), 1, 1 << 20).expect("the face");
    assert_eq!(out.len() as u64, listed[1].size);
    // It reads as a font of one face, the second one's.
    let alone = faces(&out);
    assert_eq!(alone.len(), 1);
    assert_eq!(alone[0].family, "Paper Lantern Mono");
    assert_eq!(alone[0].localized[0].name, "紙燈籠等寬");
    assert_eq!(alone[0].weight, 700);
    assert_eq!(alone[0].size, out.len() as u64);
    // And the file sums to the constant a font's checksum is held to.
    assert_eq!(checksum(&out), CHECKSUM_MAGIC);
    // The binary-search fields of the directory, for four tables.
    assert_eq!(&out[4..12], &[0, 4, 0, 64, 0, 2, 0, 0]);
}

#[test]
fn extraction_refuses_a_face_that_is_not_there_or_too_large() {
    let names = name_table(&[win(0x0409, 1, "Paper Lantern")]);
    let single = font(&[(b"name", &names)]);
    assert!(matches!(
        extract_face(&mut Cursor::new(&single), 1, 1 << 20),
        Err(FontError::NoSuchFace(1))
    ));
    assert!(matches!(
        extract_face(&mut Cursor::new(&single), 0, 16),
        Err(FontError::TooLarge)
    ));
    let both = collection(&[vec![(b"name", &names)], vec![(b"name", &names)]]);
    assert!(matches!(
        extract_face(&mut Cursor::new(&both), 0, 16),
        Err(FontError::TooLarge)
    ));
}

#[test]
fn what_is_not_a_font_is_refused() {
    for bytes in [
        &b""[..],
        b"wOFF\0\x01\0\0\0\0\0\0\0\0\0\0",
        b"not a font, only text that is long enough",
    ] {
        assert!(matches!(
            read_faces(&mut Cursor::new(bytes)),
            Err(FontError::NotAFont)
        ));
        assert!(extract_face(&mut Cursor::new(bytes), 0, 1 << 20).is_err());
    }
}

#[test]
fn a_file_that_lies_about_its_layout_is_refused_without_reading_past_it() {
    let names = name_table(&[win(0x0409, 1, "Paper Lantern")]);
    let good = font(&[(b"name", &names)]);

    // A table said to run past the end of the file.
    let mut long = good.clone();
    long[24..28].copy_from_slice(&u32::MAX.to_be_bytes());
    assert!(matches!(
        read_faces(&mut Cursor::new(&long)),
        Err(FontError::Malformed(_))
    ));
    assert!(extract_face(&mut Cursor::new(&long), 0, u64::MAX).is_err());

    // More tables than the file has room for.
    let mut many = good.clone();
    many[4..6].copy_from_slice(&200u16.to_be_bytes());
    assert!(read_faces(&mut Cursor::new(&many)).is_err());
    let mut none = good.clone();
    none[4..6].copy_from_slice(&0u16.to_be_bytes());
    assert!(read_faces(&mut Cursor::new(&none)).is_err());

    // A collection of a billion faces, and one whose face starts nowhere.
    let mut ttc = collection(&[vec![(b"name", &names)]]);
    let mut crowd = ttc.clone();
    crowd[8..12].copy_from_slice(&1_000_000_000u32.to_be_bytes());
    assert!(matches!(
        read_faces(&mut Cursor::new(&crowd)),
        Err(FontError::Malformed(_))
    ));
    ttc[12..16].copy_from_slice(&0xffff_fff0u32.to_be_bytes());
    assert!(read_faces(&mut Cursor::new(&ttc)).is_err());

    // Every prefix of a good file is either read or refused, never a panic.
    for cut in 0..good.len() {
        let _ = read_faces(&mut Cursor::new(&good[..cut]));
        let _ = extract_face(&mut Cursor::new(&good[..cut]), 0, 1 << 20);
    }
}

#[test]
fn a_name_record_pointing_outside_the_table_is_skipped() {
    let mut table = name_table(&[win(0x0409, 1, "Paper Lantern"), win(0x0404, 1, "紙燈籠體")]);
    // The second record's offset, sent past the storage.
    table[6 + 12 + 10..6 + 12 + 12].copy_from_slice(&0xfff0u16.to_be_bytes());
    let face = faces(&font(&[(b"name", &table)])).remove(0);
    assert_eq!(face.family, "Paper Lantern");
    assert!(face.localized.is_empty());
}
