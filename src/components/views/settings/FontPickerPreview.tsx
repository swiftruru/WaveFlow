import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { useFontTextOutline } from "../../../hooks/useFontTextOutline";
import {
  desktopLyricsLineStyle,
  desktopLyricsSecondWeight,
  type DesktopLyricsStyle,
} from "../../../hooks/useDesktopLyricsStyle";
import { fontDemoLines, fontDisplayNames } from "../../../lib/fontPicker";
import { pickFontFace } from "../../../lib/installedFonts";
import type { FontFamily, FontTextOutline } from "../../../lib/tauri/fonts";

/** The preview's ceiling, in px: past this a large size would show less
 *  of the line, not more. */
const PREVIEW_SIZE_MAX = 34;
/** How long a font is pointed at before it is drawn: the pointer crosses
 *  many rows on its way to one. */
const PREVIEW_DELAY_MS = 120;
/** Where the baseline lies in a line's em box, from its top. */
const BASELINE = 0.82;
/** The share of the first line shown as sung. */
const SUNG = 0.62;

/** What the preview draws: a family's two lines, once both are known. */
interface Drawn {
  family: FontFamily | null;
  lines: [string, string];
  first: FontTextOutline | null;
  second: FontTextOutline | null;
}

/**
 * Two lines of lyrics in `family`, in the look the lyrics window has:
 * its colours, its outline, its weight, its spacing. It follows the row
 * the pointer or the arrows are on, so a font is seen before it is
 * chosen.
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
  className = "",
}: {
  /** `null` for the default font. */
  family: FontFamily | null;
  look: DesktopLyricsStyle;
  /** The Chinese to write a family that has both in. */
  form: "zh-Hant" | "zh-Hans" | null;
  className?: string;
}) {
  const { t, i18n } = useTranslation();
  const size = Math.min(look.fontSize, PREVIEW_SIZE_MAX);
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
  const upright = shown?.family?.faces.filter((face) => !face.italic) ?? [];
  const axis = upright.find((face) => face.weightAxis !== null)?.weightAxis;
  const weights = axis
    ? `${axis[0]}–${axis[1]}`
    : [...new Set(upright.map((face) => face.weight))]
        .sort((a, b) => a - b)
        .join(" · ");
  const missing =
    shown !== null &&
    shown.family !== null &&
    (shown.first === null || shown.second === null);

  return (
    <aside className={`flex min-h-0 flex-col ${className}`}>
      {/* On a fixed dark ground, like the preview in Settings: the window
          floats over whatever is on the desktop. */}
      <div
        aria-hidden="true"
        className="flex min-h-32 flex-1 items-center justify-center overflow-hidden bg-zinc-800 bg-[linear-gradient(135deg,#3f3f46,#18181b)] px-4 py-5 text-center"
      >
        {shown && (
          <div
            className="max-w-full rounded-lg px-3 py-2"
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
            />
          </div>
        )}
      </div>
      <div className="space-y-1 px-5 py-3">
        <p className="flex items-baseline gap-2">
          <span dir="auto" className="truncate text-sm font-medium">
            {names.main}
          </span>
          {names.other && (
            <span dir="auto" className="truncate text-xs text-zinc-500">
              {names.other}
            </span>
          )}
        </p>
        {weights !== "" && (
          <p className="settings-description text-xs">
            {t("settings.desktopLyrics.fontPicker.weights")}{" "}
            <span dir="ltr">{weights}</span>
          </p>
        )}
        {axis && (
          <p className="settings-description text-xs">
            {t("settings.desktopLyrics.fontPicker.previewVariable")}
          </p>
        )}
        {missing && (
          <p className="settings-description text-xs">
            {t("settings.desktopLyrics.fontPicker.previewMissing")}
          </p>
        )}
      </div>
    </aside>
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
function PreviewLine({
  text,
  outline,
  size,
  weight,
  look,
  sung = false,
  opacity,
}: {
  text: string;
  outline: FontTextOutline | null;
  size: number;
  weight: number;
  look: DesktopLyricsStyle;
  /** Whether the line is the one being sung, filled part of the way. */
  sung?: boolean;
  opacity?: number;
}) {
  // An id the page can point at from `url(#…)`.
  const gradient = `wf-font-preview-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;

  if (!outline) {
    const cut = Math.round(text.length * SUNG);
    return (
      <p
        className="truncate"
        style={{
          ...desktopLyricsLineStyle(look),
          fontSize: size,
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
