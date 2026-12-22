import { invoke } from "./invoke";

/** A family's name in one language. */
export interface FontName {
  /** `zh-TW`, `zh-CN`, `zh-HK`, `ja`, `ko`, or empty for any other. */
  lang: string;
  name: string;
}

/** One face of a family: a weight, a width, upright or slanted. */
export interface InstalledFontFace {
  /** What {@link readFontFace} takes. Not a path: the page names a face
   *  it was listed, never a file. */
  id: string;
  /** "Regular", "Bold Italic", … */
  style: string;
  /** 1 to 1000, 400 being regular. */
  weight: number;
  /** 1 to 9, 5 being the normal width. */
  width: number;
  italic: boolean;
  /** `[min, max]` of the weight axis when the face is variable along it. */
  weightAxis: [number, number] | null;
  /** Bytes {@link readFontFace} returns. */
  size: number;
}

/** A font family installed on this machine. */
export interface FontFamily {
  /** The name a setting stores, in English where the font has one. */
  name: string;
  /** Its names in other languages: 蘋方-繁 for PingFang TC. */
  localized: FontName[];
  faces: InstalledFontFace[];
}

/**
 * The font families installed on this machine, by name. The backend
 * keeps the listing for the session; `refresh` has it read the font
 * folders again, for a font installed since.
 */
export function listFontFamilies(refresh = false): Promise<FontFamily[]> {
  return invoke<FontFamily[]>("list_font_families", { refresh });
}

/** The bytes of a face, as a font file of that one face. */
export function readFontFace(id: string): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>("read_font_face", { id });
}

/** A text drawn in a face, as an SVG path in the font's own units. */
export interface FontTextOutline {
  /** Path data: x from 0 to `advance`, the baseline at y = 0, y growing
   *  downwards. */
  path: string;
  advance: number;
  unitsPerEm: number;
}

/**
 * `text` as the face draws it, or `null` when the face cannot draw all
 * of it (a symbol font asked for its own Latin name). A few kilobytes,
 * where {@link readFontFace} is the whole file.
 */
export function outlineFontText(
  id: string,
  text: string,
): Promise<FontTextOutline | null> {
  return invoke<FontTextOutline | null>("outline_font_text", { id, text });
}
