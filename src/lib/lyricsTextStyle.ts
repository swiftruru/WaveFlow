import type { CSSProperties } from "react";

import { SETTINGS } from "./settingsRegistry";

/**
 * The text of a lyrics view as the user set it: the immersive column, the
 * side panel and the mini-player each keep one of these. The desktop
 * lyrics window has its own, richer style
 * ([`useDesktopLyricsStyle`](../hooks/useDesktopLyricsStyle.ts)).
 *
 * Every field is a choice or the absence of one. A view is drawn by its
 * skin (a size, a weight, a colour, a blur with the distance from the sung
 * line), and those differ from one skin to the next: there is no number to
 * write down as "the default size". So an unset field leaves the view as
 * its skin draws it, and a style with nothing set changes nothing.
 */
export interface LyricsTextStyle {
  /** The family the lines are drawn in, by the name the installed fonts
   *  are listed under. Empty for the view's own font. */
  fontFamily: string;
  /** Font size of the line being sung, in px. The other lines keep the
   *  share of it their view gives them. */
  fontSize: number | null;
  /** CSS weight of the lines, 100 to 900. */
  fontWeight: number | null;
  /** Space added after each character, in em. */
  letterSpacing: number | null;
  /** Height of a row as a multiple of the font size: of a line that
   *  wraps, and so of the distance from one line to the next. */
  lineHeight: number | null;
  /** Colour of what is not sung yet. `#rrggbb`. */
  textColor: string | null;
  /** Colour of what is sung. `#rrggbb`. */
  highlightColor: string | null;
}

export type LyricsSurface = "immersive" | "panel" | "mini";

export const LYRICS_SURFACES: readonly LyricsSurface[] = [
  "immersive",
  "panel",
  "mini",
];

/** The setting each view's style is kept under. */
export const LYRICS_TEXT_STYLE_KEYS = {
  immersive: "ui.immersive_lyrics_style",
  panel: "ui.panel_lyrics_style",
  mini: "ui.mini_lyrics_style",
} as const satisfies Record<LyricsSurface, string>;

/** Window event `useProfileSetting` re-reads on, within one webview. */
export const LYRICS_TEXT_STYLE_EVENTS: Record<LyricsSurface, string> = {
  immersive: "waveflow:immersive-lyrics-style-changed",
  panel: "waveflow:panel-lyrics-style-changed",
  mini: "waveflow:mini-lyrics-style-changed",
};

/** A style with nothing set: the view as its skin draws it. The same for
 *  the three views. */
export const UNSET_LYRICS_TEXT_STYLE: LyricsTextStyle =
  SETTINGS["ui.immersive_lyrics_style"].defaultValue;

export const LYRICS_TEXT_FIELDS = [
  "fontFamily",
  "fontSize",
  "fontWeight",
  "letterSpacing",
  "lineHeight",
  "textColor",
  "highlightColor",
] as const satisfies ReadonlyArray<keyof LyricsTextStyle>;

export const LYRICS_FONT_FAMILY_MAX_LENGTH = 128;
export const LYRICS_FONT_WEIGHT_MIN = 100;
export const LYRICS_FONT_WEIGHT_MAX = 900;
export const LYRICS_FONT_WEIGHT_STEP = 100;
export const LYRICS_LETTER_SPACING_MIN = -0.05;
export const LYRICS_LETTER_SPACING_MAX = 0.5;
export const LYRICS_LETTER_SPACING_STEP = 0.01;
export const LYRICS_LINE_HEIGHT_MIN = 1;
export const LYRICS_LINE_HEIGHT_MAX = 2.5;
export const LYRICS_LINE_HEIGHT_STEP = 0.025;

/**
 * What a view is like before anything is set, as far as a number can say
 * it: where a slider stands while its field is unset, the face a chosen
 * family is loaded in while no weight is, and the proportions a set size
 * keeps. The classic layout's values; a skin may draw the view otherwise,
 * which is why none of these is ever written to the view unasked.
 */
export interface LyricsSurfaceMetrics {
  /** Bounds of the size slider, in px. */
  sizeMin: number;
  sizeMax: number;
  /** Size of the sung line, in px. */
  size: number;
  weight: number;
  lineHeight: number;
  /** The gap between two lines, as a share of the sung line's size. */
  gap: number;
  /** The size of unsynced lyrics, as a share of the sung line's. */
  plain: number;
}

export const LYRICS_SURFACE_METRICS: Record<
  LyricsSurface,
  LyricsSurfaceMetrics
> = {
  immersive: {
    sizeMin: 16,
    sizeMax: 72,
    size: 36,
    weight: 700,
    lineHeight: 1.375,
    gap: 24 / 36,
    plain: 24 / 36,
  },
  panel: {
    sizeMin: 12,
    sizeMax: 40,
    size: 16,
    weight: 600,
    lineHeight: 1.625,
    gap: 12 / 16,
    plain: 14 / 16,
  },
  mini: {
    sizeMin: 10,
    sizeMax: 32,
    size: 15,
    weight: 600,
    lineHeight: 1.375,
    gap: 8 / 15,
    plain: 12 / 15,
  },
};

const HEX = /^#[0-9a-f]{6}$/i;

/** A number kept inside its range and on its slider's steps, or `null`
 *  for anything that is not a number. Rounded to three places afterwards:
 *  `7 * 0.01` is `0.07000000000000001`. */
function stepped(n: unknown, min: number, max: number, step: number) {
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  const snapped = Math.round(n / step) * step;
  return Number(Math.min(max, Math.max(min, snapped)).toFixed(3));
}

function familyName(v: unknown) {
  if (typeof v !== "string") return "";
  const name = v.trim();
  const control = [...name].some((c) => c < " " || c === "\u007f");
  return name.length <= LYRICS_FONT_FAMILY_MAX_LENGTH && !control ? name : "";
}

/**
 * Field by field, so one bad value (a hand-edited row, a later build's
 * shape) leaves that field unset rather than the whole style.
 */
export function parseLyricsTextStyle(
  surface: LyricsSurface,
  raw: string | null,
): LyricsTextStyle {
  if (raw == null) return UNSET_LYRICS_TEXT_STYLE;
  let parsed: Record<string, unknown>;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) {
      return UNSET_LYRICS_TEXT_STYLE;
    }
    parsed = value as Record<string, unknown>;
  } catch {
    return UNSET_LYRICS_TEXT_STYLE;
  }
  const metrics = LYRICS_SURFACE_METRICS[surface];
  const color = (v: unknown) =>
    typeof v === "string" && HEX.test(v) ? v.toLowerCase() : null;
  return {
    fontFamily: familyName(parsed.fontFamily),
    fontSize: stepped(parsed.fontSize, metrics.sizeMin, metrics.sizeMax, 1),
    fontWeight: stepped(
      parsed.fontWeight,
      LYRICS_FONT_WEIGHT_MIN,
      LYRICS_FONT_WEIGHT_MAX,
      LYRICS_FONT_WEIGHT_STEP,
    ),
    letterSpacing: stepped(
      parsed.letterSpacing,
      LYRICS_LETTER_SPACING_MIN,
      LYRICS_LETTER_SPACING_MAX,
      LYRICS_LETTER_SPACING_STEP,
    ),
    lineHeight: stepped(
      parsed.lineHeight,
      LYRICS_LINE_HEIGHT_MIN,
      LYRICS_LINE_HEIGHT_MAX,
      LYRICS_LINE_HEIGHT_STEP,
    ),
    textColor: color(parsed.textColor),
    highlightColor: color(parsed.highlightColor),
  };
}

/** Whether nothing is set: the view is its skin's. */
export function isUnsetLyricsTextStyle(style: LyricsTextStyle): boolean {
  return LYRICS_TEXT_FIELDS.every(
    (field) => style[field] === UNSET_LYRICS_TEXT_STYLE[field],
  );
}

/** What a lyrics view's root carries for `lyrics-text-style.css`. */
export interface LyricsTextAttributes {
  "data-lyrics-surface": LyricsSurface;
  /** One word per field that is set, or absent when none is. */
  "data-lyrics-text": string | undefined;
  style: CSSProperties | undefined;
}

/**
 * The style as the stylesheet reads it: a word in `data-lyrics-text` for
 * each field that is set, which is what switches its rule on, and the
 * value in a custom property. `fontFamily` is the CSS family of the loaded
 * face, absent while it loads or when the family is not installed.
 */
export function lyricsTextAttributes(
  surface: LyricsSurface,
  style: LyricsTextStyle,
  fontFamily: string | undefined,
): LyricsTextAttributes {
  const metrics = LYRICS_SURFACE_METRICS[surface];
  const words: string[] = [];
  const vars: Record<string, string | number> = {};
  if (fontFamily) {
    words.push("font");
    vars["--wf-lyrics-font"] = fontFamily;
  }
  if (style.fontSize !== null) {
    words.push("size");
    vars["--wf-lyrics-size"] = `${style.fontSize}px`;
    // Unsynced lyrics are a page of text, set smaller than a sung line.
    const plain = Math.round(style.fontSize * metrics.plain * 10) / 10;
    vars["--wf-lyrics-plain-size"] = `${plain}px`;
  }
  if (style.fontWeight !== null) {
    words.push("weight");
    vars["--wf-lyrics-weight"] = style.fontWeight;
  }
  if (style.letterSpacing !== null) {
    words.push("spacing");
    vars["--wf-lyrics-spacing"] = `${style.letterSpacing}em`;
  }
  if (style.lineHeight !== null) {
    words.push("leading");
    vars["--wf-lyrics-leading"] = style.lineHeight;
  }
  // The gap between two lines keeps its share of the size, so lines set
  // larger do not close up on each other. The line height is not counted
  // in: it already makes every row taller, and a gap that grew with it
  // too would move the lines apart twice.
  if (style.fontSize !== null) {
    const gap = style.fontSize * metrics.gap;
    words.push("gap");
    vars["--wf-lyrics-gap"] = `${Math.round(gap * 10) / 10}px`;
  }
  if (style.textColor !== null) {
    words.push("unsung");
    vars["--wf-lyrics-unsung"] = style.textColor;
  }
  if (style.highlightColor !== null) {
    words.push("sung");
    vars["--wf-lyrics-sung"] = style.highlightColor;
  }
  return {
    "data-lyrics-surface": surface,
    "data-lyrics-text": words.length > 0 ? words.join(" ") : undefined,
    style: words.length > 0 ? (vars as CSSProperties) : undefined,
  };
}

/** How a line stands to the one being sung, for `data-lyrics-line`. */
export function lyricsLineState(
  isActive: boolean,
  isPast: boolean,
): "active" | "past" | "next" {
  return isActive ? "active" : isPast ? "past" : "next";
}
