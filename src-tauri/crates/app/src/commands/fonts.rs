//! The fonts installed on this machine, for the font a lyrics surface is
//! drawn in.
//!
//! The page cannot ask the webview for them. There is no listing a page
//! may read, and naming a family in CSS is not enough either: WKWebView
//! does not apply a font the user installed, whatever name it is asked
//! by. So the listing is made here, from the font files in the folders
//! each system keeps them in, and a face is handed to the page as its
//! bytes, which it builds a `FontFace` from.
//!
//! [`list_font_families`] reads only each file's names and weight
//! ([`waveflow_core::fonts`]) and keeps the result for the session; the
//! picker asks for a fresh one when it opens, so a font installed while
//! the app runs is found. [`read_font_face`] takes the id the listing
//! gave a face and never a path: the page names a face it was shown, not
//! a file of its choosing.
//!
//! A face handed over stays in the page's memory for as long as the page
//! lives, so only the font the lyrics are set in goes that way. The
//! picker, which writes several hundred names each in its own font, asks
//! [`outline_font_text`] for the shape of the name instead: a path of a
//! few kilobytes, whatever the size of the file it came from.
//!
//! Each family is listed with the writing it sets and how its strokes
//! end, so the picker can show the Chinese fonts apart from the Latin
//! ones and the plain ones first.

use std::collections::HashMap;
use std::fs::File;
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use walkdir::WalkDir;
use waveflow_core::fonts::{self, Coverage, FaceInfo, FontScript, FontShape};

use crate::error::{AppError, AppResult};

/// A face larger than this is not listed. A CJK face is 5 to 20 MB; the
/// few past this are colour emoji, which no one sets lyrics in, and the
/// page holds every byte of a face it draws with.
const MAX_FACE_BYTES: u64 = 48 * 1024 * 1024;
/// How deep a font folder is searched. The deepest fonts lie four folders
/// down, in the system's downloaded assets on macOS.
const MAX_DEPTH: usize = 6;
/// A ceiling on the files read, so a folder that is not what it seems
/// (a link into a disk of archives) cannot hold the listing up.
const MAX_FILES: usize = 20_000;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FontName {
    /// `zh-TW`, `zh-CN`, `zh-HK`, `ja`, `ko`, or empty.
    pub lang: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FontFace {
    /// What [`read_font_face`] takes.
    pub id: String,
    pub style: String,
    pub weight: u16,
    pub width: u16,
    pub italic: bool,
    /// `[min, max]` of the weight axis of a variable face.
    pub weight_axis: Option<[u16; 2]>,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FontFamily {
    /// The name the setting stores, in English where the font has one.
    pub name: String,
    /// Its names in other languages, for the search and for showing
    /// beside the first.
    pub localized: Vec<FontName>,
    /// The writing to list it under: `zh`, `ja`, `ko`, `latin` or
    /// `other`.
    pub script: &'static str,
    /// Every writing it has the characters of, among `latin`, `zh-Hant`,
    /// `zh-Hans`, `ja` and `ko`.
    pub covers: Vec<&'static str>,
    /// How its strokes end, as far as the file says: `sans`, `serif`,
    /// `script` or `unknown`.
    pub shape: &'static str,
    pub faces: Vec<FontFace>,
}

/// A text drawn in a face, for the page to paint as an SVG path.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FontOutline {
    /// Path data in the font's units: x from 0 to `advance`, the baseline
    /// at y = 0, y growing downwards.
    pub path: String,
    pub advance: u32,
    pub units_per_em: u16,
}

/// The listing, and where each face it names is.
#[derive(Default)]
struct FontIndex {
    families: Vec<FontFamily>,
    faces: HashMap<String, (PathBuf, u32)>,
}

static INDEX: Mutex<Option<Arc<FontIndex>>> = Mutex::new(None);

/// The folders fonts are installed in, the user's own first: when two
/// folders hold the same face, the one listed first is the one kept.
fn font_folders() -> Vec<PathBuf> {
    let mut folders = Vec::new();
    // `~/Library/Fonts` on macOS, `$XDG_DATA_HOME/fonts` on Linux.
    folders.extend(dirs::font_dir());
    #[cfg(target_os = "macos")]
    {
        folders.push(PathBuf::from("/Library/Fonts"));
        folders.push(PathBuf::from("/System/Library/Fonts"));
        // The fonts the system downloads on demand (PingFang among them)
        // are not in the folder above but among its assets.
        if let Ok(assets) = std::fs::read_dir("/System/Library/AssetsV2") {
            let mut found: Vec<PathBuf> = assets
                .flatten()
                .map(|entry| entry.path())
                .filter(|path| {
                    path.file_name()
                        .and_then(|name| name.to_str())
                        .is_some_and(|name| name.starts_with("com_apple_MobileAsset_Font"))
                })
                .collect();
            found.sort();
            folders.extend(found);
        }
    }
    #[cfg(target_os = "windows")]
    {
        if let Some(local) = dirs::data_local_dir() {
            folders.push(local.join("Microsoft").join("Windows").join("Fonts"));
        }
        let windows = std::env::var_os("WINDIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
        folders.push(windows.join("Fonts"));
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Some(home) = dirs::home_dir() {
            folders.push(home.join(".fonts"));
        }
        folders.push(PathBuf::from("/usr/local/share/fonts"));
        folders.push(PathBuf::from("/usr/share/fonts"));
    }
    folders
}

fn is_font_file(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            ["ttf", "otf", "ttc", "otc"]
                .iter()
                .any(|known| extension.eq_ignore_ascii_case(known))
        })
}

/// Every face of every font file under `folders`, in the folders' order.
/// A file that cannot be read or is not a font is passed over: one bad
/// file in a folder of four hundred is not a reason to list none.
fn scan(folders: &[PathBuf]) -> Vec<(PathBuf, FaceInfo)> {
    let mut found = Vec::new();
    let mut files = 0usize;
    for folder in folders {
        let walk = WalkDir::new(folder)
            .max_depth(MAX_DEPTH)
            .sort_by_file_name()
            .into_iter()
            .flatten();
        for entry in walk {
            if !entry.file_type().is_file() || !is_font_file(entry.path()) {
                continue;
            }
            files += 1;
            if files > MAX_FILES {
                return found;
            }
            let Ok(file) = File::open(entry.path()) else {
                continue;
            };
            let Ok(faces) = fonts::read_faces(&mut BufReader::new(file)) else {
                continue;
            };
            found.extend(
                faces
                    .into_iter()
                    .map(|face| (entry.path().to_path_buf(), face)),
            );
        }
    }
    found
}

/// The id of a face: its file and its place in it, hashed, so the page
/// holds no path and the id stays the same from one listing to the next.
fn face_id(path: &Path, index: u32) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(path.to_string_lossy().as_bytes());
    hasher.update(&[0]);
    hasher.update(&index.to_be_bytes());
    hasher.finalize().to_hex()[..24].to_string()
}

/// Group the faces into families, by name whatever its case.
///
/// Left out: a face too large to hand to the page, a family whose name
/// starts with a dot (the system's own interface fonts, which it hides
/// from every font list), and a face a family already has (the same
/// style, weight, width and slant, installed twice).
fn script_name(script: FontScript) -> &'static str {
    match script {
        FontScript::Chinese => "zh",
        FontScript::Japanese => "ja",
        FontScript::Korean => "ko",
        FontScript::Latin => "latin",
        FontScript::Other => "other",
    }
}

fn covered(coverage: &Coverage) -> Vec<&'static str> {
    [
        (coverage.latin, "latin"),
        (coverage.hant, "zh-Hant"),
        (coverage.hans, "zh-Hans"),
        (coverage.kana, "ja"),
        (coverage.hangul, "ko"),
    ]
    .into_iter()
    .filter_map(|(has, name)| has.then_some(name))
    .collect()
}

fn shape_name(shape: FontShape) -> &'static str {
    match shape {
        FontShape::Sans => "sans",
        FontShape::Serif => "serif",
        FontShape::Script => "script",
        FontShape::Unknown => "unknown",
    }
}

fn group(found: Vec<(PathBuf, FaceInfo)>) -> FontIndex {
    /// A face as listed, with what is read off it for the family.
    struct Listed {
        face: FontFace,
        style: String,
        coverage: Coverage,
        shape: FontShape,
    }
    struct Family {
        name: String,
        localized: Vec<FontName>,
        faces: Vec<Listed>,
    }
    let mut families: Vec<Family> = Vec::new();
    let mut by_name: HashMap<String, usize> = HashMap::new();
    let mut index = FontIndex::default();

    for (path, face) in found {
        if face.size > MAX_FACE_BYTES || face.family.starts_with('.') {
            continue;
        }
        let key = face.family.to_lowercase();
        let at = *by_name.entry(key).or_insert_with(|| {
            families.push(Family {
                name: face.family.clone(),
                localized: Vec::new(),
                faces: Vec::new(),
            });
            families.len() - 1
        });
        let family = &mut families[at];
        for name in face.localized {
            if name.name != family.name && !family.localized.iter().any(|n| n.name == name.name) {
                family.localized.push(FontName {
                    lang: name.lang,
                    name: name.name,
                });
            }
        }
        let style = face.style.to_lowercase();
        let known = family.faces.iter().any(|other| {
            other.face.weight == face.weight
                && other.face.width == face.width
                && other.face.italic == face.italic
                && other.style == style
        });
        if known {
            continue;
        }
        let id = face_id(&path, face.index);
        index.faces.insert(id.clone(), (path, face.index));
        family.faces.push(Listed {
            face: FontFace {
                id,
                style: face.style,
                weight: face.weight,
                width: face.width,
                italic: face.italic,
                weight_axis: face.weight_axis.map(|(min, max)| [min, max]),
                size: face.size,
            },
            style,
            coverage: face.coverage,
            shape: face.shape,
        });
    }

    families.sort_by_cached_key(|family| family.name.to_lowercase());
    index.families = families
        .into_iter()
        .map(|mut family| {
            // Upright before slanted, the normal width before the others,
            // then light to heavy: the order a reader expects. At one
            // weight the regular face comes before a face of ornaments
            // or small capitals, which is not the one to write with.
            family.faces.sort_by_key(|listed| {
                (
                    listed.face.italic,
                    listed.face.width.abs_diff(5),
                    listed.face.weight,
                    !listed.face.style.eq_ignore_ascii_case("regular"),
                )
            });
            // The family sets what its regular face sets: the nearest to
            // 400 among the upright ones of normal width, which the order
            // above puts first. Its look is the first one a face states.
            let regular = family.faces.iter().min_by_key(|listed| {
                (
                    listed.face.italic,
                    listed.face.width.abs_diff(5),
                    listed.face.weight.abs_diff(400),
                )
            });
            let coverage = regular.map(|listed| listed.coverage).unwrap_or_default();
            let shape = family
                .faces
                .iter()
                .map(|listed| listed.shape)
                .find(|shape| *shape != FontShape::Unknown)
                .unwrap_or(FontShape::Unknown);
            FontFamily {
                name: family.name,
                localized: family.localized,
                script: script_name(coverage.script()),
                covers: covered(&coverage),
                shape: shape_name(shape),
                faces: family.faces.into_iter().map(|listed| listed.face).collect(),
            }
        })
        .collect();
    index
}

/// The index, made on first use or again on `refresh`. Runs on the
/// blocking pool: it opens a few hundred files.
async fn index(refresh: bool) -> AppResult<Arc<FontIndex>> {
    if !refresh {
        if let Some(index) = INDEX.lock().unwrap_or_else(|e| e.into_inner()).clone() {
            return Ok(index);
        }
    }
    let started = std::time::Instant::now();
    let built = tokio::task::spawn_blocking(|| Arc::new(group(scan(&font_folders()))))
        .await
        .map_err(|e| AppError::Other(format!("font listing task failed: {e}")))?;
    tracing::debug!(
        families = built.families.len(),
        faces = built.faces.len(),
        elapsed_ms = started.elapsed().as_millis() as u64,
        "fonts: listed the installed families"
    );
    *INDEX.lock().unwrap_or_else(|e| e.into_inner()) = Some(Arc::clone(&built));
    Ok(built)
}

/// The installed font families, by name. `refresh` reads the font folders
/// again rather than answering from the listing made earlier.
#[tauri::command]
pub async fn list_font_families(refresh: bool) -> AppResult<Vec<FontFamily>> {
    Ok(index(refresh).await?.families.clone())
}

/// The bytes of the face `id` names, as a font file of one face.
#[tauri::command]
pub async fn read_font_face(id: String) -> AppResult<tauri::ipc::Response> {
    let index = index(false).await?;
    let (path, face) = index
        .faces
        .get(&id)
        .cloned()
        .ok_or_else(|| AppError::Other("unknown font face".to_string()))?;
    let bytes = tokio::task::spawn_blocking(move || {
        let file = File::open(path)?;
        fonts::extract_face(&mut BufReader::new(file), face, MAX_FACE_BYTES)
            .map_err(|e| AppError::Other(format!("font face could not be read: {e}")))
    })
    .await
    .map_err(|e| AppError::Other(format!("font read task failed: {e}")))??;
    Ok(tauri::ipc::Response::new(bytes))
}

/// `text` as the face `id` names draws it, or `None` when the face cannot
/// draw all of it: the caller then writes the text in a font of its own.
/// `tracking` sets the characters apart, in thousandths of an em.
#[tauri::command]
pub async fn outline_font_text(
    id: String,
    text: String,
    tracking: Option<i32>,
) -> AppResult<Option<FontOutline>> {
    if text.chars().count() > fonts::MAX_OUTLINE_CHARS {
        return Ok(None);
    }
    let index = index(false).await?;
    let (path, face) = index
        .faces
        .get(&id)
        .cloned()
        .ok_or_else(|| AppError::Other("unknown font face".to_string()))?;
    tokio::task::spawn_blocking(move || {
        let file = File::open(path)?;
        let outline = fonts::outline_text_tracked(
            &mut BufReader::new(file),
            face,
            &text,
            tracking.unwrap_or(0),
        )
        .map_err(|e| AppError::Other(format!("font face could not be read: {e}")))?;
        Ok(outline.map(|outline| FontOutline {
            path: outline.path,
            advance: outline.advance,
            units_per_em: outline.units_per_em,
        }))
    })
    .await
    .map_err(|e| AppError::Other(format!("font outline task failed: {e}")))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn face(family: &str, style: &str, weight: u16) -> FaceInfo {
        FaceInfo {
            index: 0,
            family: family.to_string(),
            localized: Vec::new(),
            style: style.to_string(),
            weight,
            width: 5,
            italic: false,
            weight_axis: None,
            coverage: Coverage::default(),
            shape: FontShape::Unknown,
            size: 1024,
        }
    }

    fn at(path: &str, face: FaceInfo) -> (PathBuf, FaceInfo) {
        (PathBuf::from(path), face)
    }

    #[test]
    fn faces_of_one_family_are_grouped_and_ordered() {
        let mut slanted = face("Paper Lantern", "Italic", 400);
        slanted.italic = true;
        let mut narrow = face("Paper Lantern", "Condensed", 400);
        narrow.width = 3;
        let index = group(vec![
            at("/f/bold.ttf", face("Paper Lantern", "Bold", 700)),
            at("/f/italic.ttf", slanted),
            at("/f/narrow.ttf", narrow),
            at("/f/other.ttf", face("Another", "Regular", 400)),
            at("/f/regular.ttf", face("paper lantern", "Regular", 400)),
        ]);
        let names: Vec<&str> = index.families.iter().map(|f| f.name.as_str()).collect();
        assert_eq!(names, ["Another", "Paper Lantern"]);
        let styles: Vec<&str> = index.families[1]
            .faces
            .iter()
            .map(|f| f.style.as_str())
            .collect();
        assert_eq!(styles, ["Regular", "Bold", "Condensed", "Italic"]);
        assert_eq!(index.faces.len(), 5);
    }

    #[test]
    fn the_regular_face_comes_before_another_of_its_weight() {
        let index = group(vec![
            at("/fonts/a.ttf", face("Paper Lantern", "Ornaments", 400)),
            at("/fonts/b.ttf", face("Paper Lantern", "Regular", 400)),
            at("/fonts/c.ttf", face("Paper Lantern", "Light", 300)),
        ]);
        let styles: Vec<&str> = index.families[0]
            .faces
            .iter()
            .map(|face| face.style.as_str())
            .collect();
        assert_eq!(styles, ["Light", "Regular", "Ornaments"]);
    }

    #[test]
    fn a_family_is_listed_under_what_its_regular_face_sets() {
        let mut light = face("Paper Lantern", "Light", 300);
        light.coverage.latin = true;
        let mut regular = face("Paper Lantern", "Regular", 400);
        regular.coverage = Coverage {
            latin: true,
            hant: true,
            bopomofo: true,
            ..Coverage::default()
        };
        let mut bold = face("Paper Lantern", "Bold", 700);
        bold.shape = FontShape::Sans;
        let index = group(vec![
            at("/fonts/a.ttf", light),
            at("/fonts/b.ttf", regular),
            at("/fonts/c.ttf", bold),
        ]);
        let family = &index.families[0];
        assert_eq!(family.script, "zh");
        assert_eq!(family.covers, ["latin", "zh-Hant"]);
        // The first face that says how it looks speaks for the family.
        assert_eq!(family.shape, "sans");
    }

    #[test]
    fn a_family_that_says_nothing_is_other_and_unknown() {
        let index = group(vec![at(
            "/fonts/a.ttf",
            face("Paper Lantern", "Regular", 400),
        )]);
        let family = &index.families[0];
        assert_eq!(family.script, "other");
        assert!(family.covers.is_empty());
        assert_eq!(family.shape, "unknown");
    }

    #[test]
    fn a_face_installed_twice_is_listed_once_from_the_first_folder() {
        let index = group(vec![
            at("/user/a.ttf", face("Paper Lantern", "Regular", 400)),
            at("/system/a.ttf", face("Paper Lantern", "regular", 400)),
        ]);
        let faces = &index.families[0].faces;
        assert_eq!(faces.len(), 1);
        assert_eq!(index.faces[&faces[0].id].0, PathBuf::from("/user/a.ttf"));
    }

    #[test]
    fn hidden_and_oversized_faces_are_left_out() {
        let mut huge = face("Emoji", "Regular", 400);
        huge.size = MAX_FACE_BYTES + 1;
        let index = group(vec![
            at("/f/ui.ttf", face(".Interface", "Regular", 400)),
            at("/f/emoji.ttc", huge),
        ]);
        assert!(index.families.is_empty());
        assert!(index.faces.is_empty());
    }

    #[test]
    fn the_names_of_every_face_are_gathered_once() {
        let mut regular = face("Paper Lantern", "Regular", 400);
        regular.localized = vec![fonts::LocalizedName {
            lang: "zh-TW".into(),
            name: "紙燈籠體".into(),
        }];
        let mut bold = face("Paper Lantern", "Bold", 700);
        bold.localized = vec![
            fonts::LocalizedName {
                lang: "zh-TW".into(),
                name: "紙燈籠體".into(),
            },
            fonts::LocalizedName {
                lang: "ja".into(),
                name: "かみちょうちん".into(),
            },
        ];
        let index = group(vec![at("/f/r.ttf", regular), at("/f/b.ttf", bold)]);
        let names: Vec<&str> = index.families[0]
            .localized
            .iter()
            .map(|n| n.name.as_str())
            .collect();
        assert_eq!(names, ["紙燈籠體", "かみちょうちん"]);
    }

    #[test]
    fn an_id_names_one_face_of_one_file_and_gives_no_path_away() {
        let a = face_id(Path::new("/fonts/a.ttc"), 0);
        assert_eq!(a, face_id(Path::new("/fonts/a.ttc"), 0));
        assert_ne!(a, face_id(Path::new("/fonts/a.ttc"), 1));
        assert_ne!(a, face_id(Path::new("/fonts/b.ttc"), 0));
        assert_eq!(a.len(), 24);
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn a_folder_is_searched_for_font_files_and_the_rest_is_passed_over() {
        let dir = tempfile::tempdir().expect("a folder");
        std::fs::create_dir(dir.path().join("deep")).expect("a subfolder");
        std::fs::write(dir.path().join("notes.txt"), b"not a font").expect("a file");
        // Named like fonts, holding none: skipped, not an error.
        std::fs::write(dir.path().join("fake.ttf"), b"not a font either").expect("a file");
        std::fs::write(dir.path().join("deep").join("EMPTY.OTF"), b"").expect("a file");
        let missing = dir.path().join("no such folder");
        assert!(scan(&[missing, dir.path().to_path_buf()]).is_empty());
        assert!(is_font_file(Path::new("/fonts/Paper.TTC")));
        assert!(!is_font_file(Path::new("/fonts/Paper.woff2")));
        assert!(!is_font_file(Path::new("/fonts/ttf")));
    }
}
