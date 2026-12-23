import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";

import { useFontTextOutline } from "../../../hooks/useFontTextOutline";
import {
  desktopLyricsLineStyle,
  desktopLyricsSecondWeight,
  type DesktopLyricsStyle,
} from "../../../hooks/useDesktopLyricsStyle";
import {
  fontDemoLines,
  fontDisplayNames,
  fontWeightGlyph,
} from "../../../lib/fontPicker";
import { fontWeightFaces, pickFontFace } from "../../../lib/installedFonts";
import type {
  FontFamily,
  FontTextOutline,
  InstalledFontFace,
} from "../../../lib/tauri/fonts";

/** The preview's ceiling, in px: past this a large size would show less
 *  of the line, not more. */
const PREVIEW_SIZE_MAX = 40;
/** The stage's height, in px, and what its padding and the padding of
 *  the box the lines are in leave of it. A fixed height: the fonts under
 *  the stage do not move when the line drawn in it changes. */
const STAGE_HEIGHT = 160;
const STAGE_ROOM = STAGE_HEIGHT - 2 * 16 - 2 * 8;
/** How long a font is pointed at before it is drawn: the pointer crosses
 *  many fonts on its way to one. */
const PREVIEW_DELAY_MS = 120;
/** Where the baseline lies in a line's em box, from its top. */
const BASELINE = 0.82;
/** The share of the first line shown as sung. */
const SUNG = 0.62;
/** The share of the stage's width a line in the interface font may take, in percent. */
const FALLBACK_WIDTH = 90;
/** The size a weight is drawn at, the box it is drawn in and where its
 *  baseline lies in it, in px. */
const WEIGHT_SIZE = 20;
const WEIGHT_HEIGHT = 26;
const WEIGHT_BASELINE = 20;

/**
 * A text drawn from its outline, set like a line of text of `size`: the
 * same baseline whatever the font's own height. It shrinks to the room
 * it is given rather than being cut.
 */
export function FontOutlineText({
  outline,
  size,
  height,
  baseline,
}: {
  outline: FontTextOutline;
  size: number;
  /** The box's height and where the baseline lies in it, in px. */
  height: number;
  baseline: number;
}) {
  const unit = outline.unitsPerEm / size;
  return (
    <svg
      aria-hidden="true"
      width={Math.ceil(outline.advance / unit)}
      height={height}
      viewBox={`0 ${-baseline * unit} ${outline.advance} ${height * unit}`}
      preserveAspectRatio="xMinYMid meet"
      fill="currentColor"
      className="block max-w-full overflow-visible"
    >
      <path d={outline.path} />
    </svg>
  );
}

/** What the preview draws: a family's two lines, once both are known. */
interface Drawn {
  family: FontFamily | null;
  lines: [string, string];
  first: FontTextOutline | null;
  second: FontTextOutline | null;
}

/**
 * Two lines of lyrics in `family`, in the look the lyrics window has:
 * its colours, its outline, its weight, its spacing. It follows the font
 * the pointer or the arrows are on, so a font is seen before it is
 * chosen.
 *
 * A stage across the dialog, since the lyrics window is a wide strip
 * over the desktop: the line is seen at the length it has there. Under
 * it the family's name and its weights, each drawn in its own face, the
 * one the lyrics take marked.
 *
 * Drawn from the font's outlines, never by loading the font: a face
 * given to the page is kept until the window closes, and this shows as
 * many fonts as the pointer crosses. What that costs: a variable font is
 * drawn at its default weight, and the letters are set side by side
 * without the font's own kerning.
 */
export function FontPickerPreview({
  family,
  look,
  form,
  inUse,
  className = "",
}: {
  /** `null` for the default font. */
  family: FontFamily | null;
  look: DesktopLyricsStyle;
  /** The Chinese to write a family that has both in. */
  form: "zh-Hant" | "zh-Hans" | null;
  /** Whether `family` is the one the lyrics are set in. */
  inUse: boolean;
  className?: string;
}) {
  const { t, i18n } = useTranslation();
  // Both lines inside the stage, whatever the line height.
  const size = Math.floor(
    Math.min(
      look.fontSize,
      PREVIEW_SIZE_MAX,
      STAGE_ROOM / (look.lineHeight * (1 + look.secondLineScale)),
    ),
  );
  const secondWeight = desktopLyricsSecondWeight(look.fontWeight);
  const tracking = Math.round(look.letterSpacing * 1000);
  const lines = fontDemoLines(family, form);
  const firstFace = family ? pickFontFace(family, look.fontWeight) : undefined;
  const secondFace = family ? pickFontFace(family, secondWeight) : undefined;
  const first = useFontTextOutline(
    firstFace,
    family ? lines[0] : null,
    tracking,
    PREVIEW_DELAY_MS,
  );
  const second = useFontTextOutline(
    secondFace,
    family ? lines[1] : null,
    tracking,
    PREVIEW_DELAY_MS,
  );

  // The font before stays up until this one can be drawn whole, rather
  // than an empty box between the two.
  const [held, setHeld] = useState<Drawn | null>(null);
  const ready = first !== undefined && second !== undefined;
  if (
    ready &&
    (held === null ||
      held.family !== family ||
      held.first !== first ||
      held.second !== second ||
      held.lines[0] !== lines[0])
  ) {
    setHeld({ family, lines, first, second });
  }
  const shown: Drawn | null = ready ? { family, lines, first, second } : held;

  const names = shown?.family
    ? fontDisplayNames(shown.family, i18n.language)
    : {
        main: t("settings.desktopLyrics.fontDefault"),
        other: t("settings.desktopLyrics.fontPicker.defaultHint"),
      };
  const variable =
    shown?.family?.faces.some(
      (face) => !face.italic && face.weightAxis !== null,
    ) ?? false;
  const missing =
    shown !== null &&
    shown.family !== null &&
    (shown.first === null || shown.second === null);
  // One line of it, so the fonts underneath stay where they are: what
  // the stage could not draw matters more than how it drew it.
  const note = missing
    ? t("settings.desktopLyrics.fontPicker.previewMissing")
    : variable
      ? t("settings.desktopLyrics.fontPicker.previewVariable")
      : null;

  return (
    <section className={`flex shrink-0 flex-col ${className}`}>
      {/* On a fixed dark ground, like the preview in Settings: the window
          floats over whatever is on the desktop. */}
      <div
        aria-hidden="true"
        style={{ height: STAGE_HEIGHT }}
        className="flex items-center justify-center overflow-hidden bg-zinc-800 bg-[linear-gradient(135deg,#3f3f46,#18181b)] px-5 py-4 text-center [container-type:inline-size]"
      >
        {shown && (
          <div
            className="max-w-full rounded-lg px-4 py-2"
            style={{
              backgroundColor: `rgba(0,0,0,${look.backgroundOpacity / 100})`,
            }}
          >
            <PreviewLine
              text={shown.lines[0]}
              outline={shown.first}
              size={size}
              weight={look.fontWeight}
              look={look}
              sung
            />
            <PreviewLine
              text={shown.lines[1]}
              outline={shown.second}
              size={Math.round(size * look.secondLineScale)}
              weight={secondWeight}
              look={look}
              opacity={look.secondLineOpacity}
              lead={{ text: shown.lines[0], size }}
            />
          </div>
        )}
      </div>
      <div className="flex h-16 items-center justify-between gap-4 px-5">
        <div className="min-w-0 space-y-0.5">
          <p className="flex items-center gap-2">
            <span dir="auto" className="truncate text-sm font-medium">
              {names.main}
            </span>
            {names.other && (
              <span dir="auto" className="truncate text-xs text-zinc-500">
                {names.other}
              </span>
            )}
            {inUse && shown?.family === family && (
              <Check
                size={14}
                aria-hidden="true"
                className="shrink-0 text-emerald-500"
              />
            )}
          </p>
          {note && (
            <p className="settings-description truncate text-xs" title={note}>
              {note}
            </p>
          )}
        </div>
        {shown?.family && (
          <FontWeights
            family={shown.family}
            used={pickFontFace(shown.family, look.fontWeight)}
            label={t("settings.desktopLyrics.fontPicker.weights")}
          />
        )}
      </div>
    </section>
  );
}

/**
 * The weights `family` has, lightest first, each as a character drawn in
 * its own face over its number; `used` is the face the lyrics take. A
 * variable face is one file, shown once with the span of its axis.
 */
export function FontWeights({
  family,
  used,
  label,
}: {
  family: FontFamily;
  used: InstalledFontFace | undefined;
  label: string;
}) {
  const faces = fontWeightFaces(family);
  if (faces.length === 0) return null;
  const glyph = fontWeightGlyph(family);
  return (
    <ul
      aria-label={label}
      dir="ltr"
      className="flex max-w-[60%] shrink-0 items-end gap-3 overflow-hidden"
    >
      {faces.map((face) => (
        <FontWeight
          key={face.id}
          face={face}
          glyph={glyph}
          used={face.id === used?.id}
        />
      ))}
    </ul>
  );
}

function FontWeight({
  face,
  glyph,
  used,
}: {
  face: InstalledFontFace;
  glyph: string | null;
  used: boolean;
}) {
  const outline = useFontTextOutline(face, glyph, 0, PREVIEW_DELAY_MS);
  return (
    <li
      aria-current={used ? "true" : undefined}
      className={`flex shrink-0 flex-col items-center border-b-2 pb-0.5 text-[11px] tabular-nums ${
        used
          ? "border-emerald-500 text-emerald-600 dark:text-emerald-400"
          : "border-transparent text-zinc-500"
      }`}
    >
      {glyph !== null && (
        <span
          style={{ height: WEIGHT_HEIGHT }}
          className="flex items-center text-zinc-900 dark:text-zinc-100"
        >
          {outline && (
            <FontOutlineText
              outline={outline}
              size={WEIGHT_SIZE}
              height={WEIGHT_HEIGHT}
              baseline={WEIGHT_BASELINE}
            />
          )}
        </span>
      )}
      {face.weightAxis
        ? `${face.weightAxis[0]}–${face.weightAxis[1]}`
        : face.weight}
    </li>
  );
}

/** `#rrggbb` at `alpha`. */
function rgba(color: string, alpha: number): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * One line of the preview. Drawn from `outline`; written in the
 * interface font when there is none, which is the default font's own
 * line and what the lyrics window falls back on for a font that lacks
 * the characters.
 */
/**
 * How wide `text` is in ems, near enough to keep a line the interface
 * font writes inside the stage: a full-width character is an em, a Latin
 * letter a little over half of one.
 */
function roughEms(text: string, spacing: number): number {
  let ems = 0;
  for (const char of text) {
    const wide = (char.codePointAt(0) ?? 0) > 0x2e7f;
    ems += (wide ? 1 : char === " " ? 0.3 : 0.55) + Math.max(0, spacing);
  }
  return Math.max(1, ems);
}

function PreviewLine({
  text,
  outline,
  size,
  weight,
  look,
  sung = false,
  opacity,
  lead,
}: {
  text: string;
  outline: FontTextOutline | null;
  size: number;
  weight: number;
  look: DesktopLyricsStyle;
  /** Whether the line is the one being sung, filled part of the way. */
  sung?: boolean;
  opacity?: number;
  /** The line above and its size: this one keeps its share of it. */
  lead?: { text: string; size: number };
}) {
  // An id the page can point at from `url(#…)`.
  const gradient = `wf-font-preview-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;

  if (!outline) {
    const cut = Math.round(text.length * SUNG);
    // A drawn line shrinks to the stage as a picture does. This one is
    // text, so its size is capped by the stage's width over its length,
    // and a second line by what that leaves the first, to stay under it.
    const room = (line: string) =>
      FALLBACK_WIDTH / roughEms(line, look.letterSpacing);
    const fit = Math.min(
      room(text),
      lead ? (room(lead.text) * size) / lead.size : Infinity,
    ).toFixed(2);
    return (
      <p
        className="truncate"
        style={{
          ...desktopLyricsLineStyle(look),
          fontSize: `min(${size}px, ${fit}cqw)`,
          fontWeight: weight,
          color: look.textColor,
          opacity,
        }}
      >
        {sung ? (
          <>
            <span style={{ color: look.highlightColor }}>
              {text.slice(0, cut)}
            </span>
            {text.slice(cut)}
          </>
        ) : (
          text
        )}
      </p>
    );
  }

  // Font units to a CSS pixel.
  const unit = outline.unitsPerEm / size;
  // The spacing is added after every character, the last included: the
  // line is centred on what is drawn, not on that.
  const trailing = Math.max(0, look.letterSpacing) * outline.unitsPerEm;
  const inked = Math.max(1, outline.advance - trailing);
  const pad = (look.outlineWidth + 1) * unit;
  const lineHeight = size * look.lineHeight;
  const top = -((lineHeight - size) / 2 + size * BASELINE) * unit;
  const edge = SUNG * inked;
  const soft = look.fillSoftness * outline.unitsPerEm;
  const stop = (at: number) => Math.min(1, Math.max(0, at / inked));

  return (
    <svg
      width={(inked + 2 * pad) / unit}
      height={lineHeight}
      viewBox={`${-pad} ${top} ${inked + 2 * pad} ${lineHeight * unit}`}
      className="mx-auto block overflow-visible"
      style={{ maxWidth: "100%", height: "auto", opacity }}
    >
      {sung && (
        <defs>
          <linearGradient
            id={gradient}
            gradientUnits="userSpaceOnUse"
            x1={0}
            y1={0}
            x2={inked}
            y2={0}
          >
            <stop
              offset={stop(edge - soft / 2)}
              stopColor={look.highlightColor}
            />
            <stop offset={stop(edge + soft / 2)} stopColor={look.textColor} />
          </linearGradient>
        </defs>
      )}
      {/* The outline under the letters, as wide outside them as the
          lyrics window's: a stroke is centred on the edge, so twice the
          width, and the half inside is covered. */}
      {look.outlineWidth > 0 && (
        <path
          d={outline.path}
          fill="none"
          stroke={rgba(look.outlineColor, 0.85)}
          strokeWidth={2 * look.outlineWidth * unit}
          strokeLinejoin="round"
        />
      )}
      <path
        d={outline.path}
        fill={sung ? `url(#${gradient})` : look.textColor}
      />
    </svg>
  );
}
