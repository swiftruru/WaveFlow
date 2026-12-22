//! What a face is for and what it looks like, as far as its file says:
//! the writing it can set, and whether its strokes end plain or in serifs.
//!
//! A list of several hundred installed fonts is of little use in one
//! alphabet. Someone choosing a font for Chinese lyrics wants the Chinese
//! fonts, and the plain heavy ones first.
//!
//! The writing is read off the character map, which cannot be wrong: the
//! face has the glyphs or it does not. The look is a guess. A font states
//! it in two places, PANOSE and the family class, that many leave empty,
//! so the family's names are read first: 黑體, Gothic and Sans say one
//! thing, 明朝, Song and Serif another. A face that says nothing either
//! way is [`FontShape::Unknown`], never assumed to be one or the other.

/// The characters a face must all have to be taken to set a writing.
/// Common ones, and for Chinese the ones a song is made of: a Japanese
/// font has 體 and 灣 but neither 嗎 nor 妳.
pub(super) const SAMPLE_LATIN: &str = "Aaegnz";
pub(super) const SAMPLE_HANT: &str = "的我你們這麼嗎啊妳體灣裡";
pub(super) const SAMPLE_HANS: &str = "的我你们这么吗啊体湾里";
pub(super) const SAMPLE_KANA: &str = "あのアン";
pub(super) const SAMPLE_HANGUL: &str = "한가는";
pub(super) const SAMPLE_BOPOMOFO: &str = "ㄅㄆㄇ";

/// The writings a face has the characters of.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Coverage {
    pub latin: bool,
    /// Chinese as written in Taiwan and Hong Kong.
    pub hant: bool,
    /// Chinese as written in mainland China.
    pub hans: bool,
    pub kana: bool,
    pub hangul: bool,
    /// The phonetic letters a Chinese font carries and a Japanese or
    /// Korean one does not.
    pub bopomofo: bool,
}

/// The writing a face was made for: the one to list it under.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FontScript {
    Chinese,
    Japanese,
    Korean,
    Latin,
    /// Another writing, or symbols.
    Other,
}

/// How the strokes of a face end.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FontShape {
    /// Plain or rounded ends: 黑體, 圓體, Gothic, Grotesque.
    Sans,
    /// Serifs: 明體, 宋體, Mincho, Roman.
    Serif,
    /// Written by hand, or made for show: 楷書, 行書, scripts, display
    /// faces, ornaments.
    Script,
    Unknown,
}

impl Coverage {
    /// The writing to list the face under.
    ///
    /// A Japanese or Korean font holds most of the Chinese characters
    /// too, and sometimes every one sampled. What it lacks is Bopomofo,
    /// so a face with kana or hangul is Chinese only if it has that.
    pub fn script(&self) -> FontScript {
        let chinese = self.hant || self.hans;
        if chinese && (self.bopomofo || !(self.kana || self.hangul)) {
            FontScript::Chinese
        } else if self.hangul {
            // Before kana: a Korean font has kana, a Japanese one no
            // hangul.
            FontScript::Korean
        } else if self.kana {
            FontScript::Japanese
        } else if self.latin {
            FontScript::Latin
        } else {
            FontScript::Other
        }
    }
}

/// Words of a family's name that say how its strokes end, in any of the
/// names a font carries.
const SANS_WORDS: &[&str] = &[
    "sans",
    "gothic",
    "grotesk",
    "grotesque",
    "rounded",
    "黑",
    "圓",
    "圆",
    "ゴシック",
    "丸",
    "고딕",
];
const SERIF_WORDS: &[&str] = &[
    "serif", "mincho", "myungjo", "batang", "明", "宋", "명조", "바탕",
];
const SCRIPT_WORDS: &[&str] = &[
    "script", "handwrit", "brush", "ornament", "dingbat", "楷", "行書", "行书", "隸", "隶", "篆",
    "魏碑", "手", "筆", "笔", "ペン", "붓",
];
/// The same in the Latin spelling of Chinese and Japanese names. Looked
/// for only in a face that sets one of those writings: `ming` and `kai`
/// are inside too many Latin names to mean anything there.
const CJK_SANS_WORDS: &[&str] = &["hei", "yuan", "maru", "round", "pingfang"];
const CJK_SERIF_WORDS: &[&str] = &["ming", "song", "sung"];
const CJK_SCRIPT_WORDS: &[&str] = &["kai", "xing", "libian", "baoli", "weibei"];

/// How the strokes of a face end, from its family's `names`, then from
/// what its `OS/2` table states (`panose`, ten bytes, and `family_class`).
/// `cjk` says the face sets Chinese, Japanese or Korean.
pub fn shape(names: &[&str], cjk: bool, panose: &[u8; 10], family_class: u16) -> FontShape {
    let names: Vec<String> = names.iter().map(|name| name.to_lowercase()).collect();
    let said = |words: &[&str]| {
        names
            .iter()
            .any(|name| words.iter().any(|word| name.contains(word)))
    };
    // Plain before serif: "Sans Serif" is plain. Plain before hand too:
    // a 黑體 whose Latin name has `kai` in it is still a 黑體.
    if said(SANS_WORDS) || (cjk && said(CJK_SANS_WORDS)) {
        return FontShape::Sans;
    }
    if said(SCRIPT_WORDS) || (cjk && said(CJK_SCRIPT_WORDS)) {
        return FontShape::Script;
    }
    if said(SERIF_WORDS) || (cjk && said(CJK_SERIF_WORDS)) {
        return FontShape::Serif;
    }

    // PANOSE: the family kind, then for a text face its serif style.
    match (panose[0], panose[1]) {
        (2, 11..=15) => return FontShape::Sans,
        (2, 2..=10) => return FontShape::Serif,
        (3 | 4, _) => return FontShape::Script,
        _ => {}
    }
    // The family class, in its high byte: 1 to 5 and 7 are the serif
    // classes, 8 is sans serif, 9 ornamental, 10 script.
    match family_class >> 8 {
        1..=5 | 7 => FontShape::Serif,
        8 => FontShape::Sans,
        9 | 10 => FontShape::Script,
        _ => FontShape::Unknown,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NONE: [u8; 10] = [0; 10];

    fn covering(set: impl FnOnce(&mut Coverage)) -> Coverage {
        let mut coverage = Coverage::default();
        set(&mut coverage);
        coverage
    }

    #[test]
    fn a_chinese_font_is_listed_as_chinese() {
        let big5 = covering(|c| {
            c.latin = true;
            c.hant = true;
            c.kana = true;
            c.bopomofo = true;
        });
        assert_eq!(big5.script(), FontScript::Chinese);
        let plain = covering(|c| c.hans = true);
        assert_eq!(plain.script(), FontScript::Chinese);
    }

    #[test]
    fn a_japanese_font_that_has_the_chinese_sample_is_still_japanese() {
        let japanese = covering(|c| {
            c.latin = true;
            c.hant = true;
            c.kana = true;
        });
        assert_eq!(japanese.script(), FontScript::Japanese);
    }

    #[test]
    fn a_korean_font_is_korean_though_it_has_kana() {
        let korean = covering(|c| {
            c.latin = true;
            c.kana = true;
            c.hangul = true;
        });
        assert_eq!(korean.script(), FontScript::Korean);
        let with_hanja = covering(|c| {
            c.hant = true;
            c.hangul = true;
        });
        assert_eq!(with_hanja.script(), FontScript::Korean);
    }

    #[test]
    fn a_font_of_every_writing_is_listed_as_chinese() {
        let all = covering(|c| {
            c.latin = true;
            c.hant = true;
            c.hans = true;
            c.kana = true;
            c.hangul = true;
            c.bopomofo = true;
        });
        assert_eq!(all.script(), FontScript::Chinese);
    }

    #[test]
    fn latin_and_the_rest() {
        assert_eq!(covering(|c| c.latin = true).script(), FontScript::Latin);
        assert_eq!(Coverage::default().script(), FontScript::Other);
    }

    #[test]
    fn the_name_says_the_shape() {
        for (name, cjk, expected) in [
            ("Paper Sans", false, FontShape::Sans),
            ("Paper Sans Serif", false, FontShape::Sans),
            ("Paper Serif", false, FontShape::Serif),
            ("Paper Gothic", false, FontShape::Sans),
            ("Paper Rounded", false, FontShape::Sans),
            ("Paper Script", false, FontShape::Script),
            ("Paper Ornaments", false, FontShape::Script),
            ("紙燈黑體", true, FontShape::Sans),
            ("紙燈圓體", true, FontShape::Sans),
            ("紙燈明體", true, FontShape::Serif),
            ("纸灯宋体", true, FontShape::Serif),
            ("紙燈楷體", true, FontShape::Script),
            ("紙灯ゴシック", true, FontShape::Sans),
            ("紙灯明朝", true, FontShape::Serif),
            ("종이 고딕", true, FontShape::Sans),
            ("Paper Heiti", true, FontShape::Sans),
            ("Paper Mincho", true, FontShape::Serif),
            ("Paper Songti", true, FontShape::Serif),
            ("Paper Kaiti", true, FontShape::Script),
        ] {
            assert_eq!(shape(&[name], cjk, &NONE, 0), expected, "{name}");
        }
    }

    #[test]
    fn any_of_the_names_can_say_it() {
        assert_eq!(
            shape(&["Paper Lantern", "紙燈黑體"], true, &NONE, 0),
            FontShape::Sans
        );
    }

    #[test]
    fn a_plain_word_wins_over_a_hand_word_in_the_same_family() {
        // A 黑體 whose Latin name happens to hold `kai`.
        assert_eq!(
            shape(&["PaperKai Gothic", "紙燈黑體"], true, &NONE, 0),
            FontShape::Sans
        );
    }

    #[test]
    fn latin_spellings_of_chinese_words_mean_nothing_in_a_latin_font() {
        // "Charming", "Kailasa", "Song": not a 明體, a 楷書 or a 宋體.
        for name in ["Charming", "Kailasa", "Paper Song", "Height"] {
            assert_eq!(
                shape(&[name], false, &NONE, 0),
                FontShape::Unknown,
                "{name}"
            );
        }
    }

    #[test]
    fn panose_is_read_when_the_name_says_nothing() {
        let panose = |kind: u8, serif: u8| {
            let mut bytes = NONE;
            bytes[0] = kind;
            bytes[1] = serif;
            bytes
        };
        assert_eq!(shape(&["Paper"], false, &panose(2, 11), 0), FontShape::Sans);
        assert_eq!(shape(&["Paper"], false, &panose(2, 15), 0), FontShape::Sans);
        assert_eq!(shape(&["Paper"], false, &panose(2, 2), 0), FontShape::Serif);
        assert_eq!(
            shape(&["Paper"], false, &panose(3, 0), 0),
            FontShape::Script
        );
        assert_eq!(
            shape(&["Paper"], false, &panose(4, 0), 0),
            FontShape::Script
        );
        // "Any" and "no fit" say nothing.
        assert_eq!(
            shape(&["Paper"], false, &panose(2, 0), 0),
            FontShape::Unknown
        );
        assert_eq!(
            shape(&["Paper"], false, &panose(2, 1), 0),
            FontShape::Unknown
        );
    }

    #[test]
    fn the_family_class_is_read_last() {
        assert_eq!(shape(&["Paper"], false, &NONE, 0x0800), FontShape::Sans);
        assert_eq!(shape(&["Paper"], false, &NONE, 0x0105), FontShape::Serif);
        assert_eq!(shape(&["Paper"], false, &NONE, 0x0A02), FontShape::Script);
        assert_eq!(shape(&["Paper"], false, &NONE, 0), FontShape::Unknown);
        // The name is believed before the tables.
        assert_eq!(
            shape(&["Paper Sans"], false, &NONE, 0x0105),
            FontShape::Sans
        );
    }

    #[test]
    fn a_roundhand_is_not_a_rounded_face() {
        let mut hand = NONE;
        hand[0] = 3;
        assert_eq!(
            shape(&["Paper Roundhand"], false, &hand, 0),
            FontShape::Script
        );
    }
}
