import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { RotateCcw } from "lucide-react";

import {
  DEFAULT_DESKTOP_LYRICS_STYLE,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  type DesktopLyricsStyle,
} from "../../../hooks/useDesktopLyricsStyle";
import { useInstalledFont } from "../../../hooks/useInstalledFont";
import {
  LYRICS_FONT_WEIGHT_MAX,
  LYRICS_FONT_WEIGHT_MIN,
  LYRICS_FONT_WEIGHT_STEP,
  LYRICS_LETTER_SPACING_MAX,
  LYRICS_LETTER_SPACING_MIN,
  LYRICS_LETTER_SPACING_STEP,
  LYRICS_LINE_HEIGHT_MAX,
  LYRICS_LINE_HEIGHT_MIN,
  LYRICS_LINE_HEIGHT_STEP,
  LYRICS_SURFACE_METRICS,
  isUnsetLyricsTextStyle,
  type LyricsSurface,
  type LyricsTextStyle,
} from "../../../lib/lyricsTextStyle";
import { DesktopLyricsFontBar } from "./DesktopLyricsFontBar";
import { FontPickerModal } from "./FontPickerModal";
import { OptionalColorField, OptionalRangeField } from "./LyricsTextFields";
import { LyricsTextPreview } from "./LyricsTextPreview";

/** What the colour wells show while no colour is chosen. The panel's
 *  lines take theirs from the theme, so these are only a place to start
 *  from. */
const RESTING_SUNG = "#ffffff";
const RESTING_UNSUNG = "#a1a1aa";

/**
 * The text style of one lyrics view (the immersive column, the side
 * panel or the mini-player): its preview, the font under it, then the
 * colours and the layout.
 *
 * Nothing is set to begin with, and the view is then as its skin draws
 * it. Each control sets its own field and can give it back, so a size
 * can be chosen without taking the weight or the colours with it.
 *
 * The view's style is handed in, not read here: the card keeps this one
 * editor for its three views and swaps what it edits, so a change of tab
 * rewrites the values in place and the page under it does not move.
 */
export function LyricsTextStyleEditor({
  surface,
  style,
  ready,
  update,
  reset,
}: {
  surface: LyricsSurface;
  style: LyricsTextStyle;
  /** Whether the profile's value has been read. */
  ready: boolean;
  update: (patch: Partial<LyricsTextStyle>) => void;
  reset: () => void;
}) {
  const { t } = useTranslation();
  const metrics = LYRICS_SURFACE_METRICS[surface];
  const weight = style.fontWeight ?? metrics.weight;
  // The font in use when the picker opened, while it is open: the fonts
  // tried on the way are not loaded into this window, only the one the
  // dialog closes on (a loaded face is never given back).
  const [fontAtOpen, setFontAtOpen] = useState<string | null>(null);
  const pickingFont = fontAtOpen !== null;
  const drawnFamily = fontAtOpen ?? style.fontFamily;
  const font = useInstalledFont(drawnFamily, weight);

  // The picker draws its two sample lines in the look they are chosen
  // for: this view's, in the shape the picker reads.
  const pickerLook = useMemo<DesktopLyricsStyle>(
    () => ({
      ...DEFAULT_DESKTOP_LYRICS_STYLE,
      fontFamily: style.fontFamily,
      fontSize: Math.min(
        FONT_SIZE_MAX,
        Math.max(FONT_SIZE_MIN, style.fontSize ?? metrics.size),
      ),
      fontWeight: weight,
      letterSpacing: style.letterSpacing ?? 0,
      lineHeight: style.lineHeight ?? metrics.lineHeight,
      textColor: style.textColor ?? RESTING_UNSUNG,
      highlightColor: style.highlightColor ?? RESTING_SUNG,
      outlineWidth: 0,
      fillSoftness: 0,
      backgroundOpacity: 0,
    }),
    [style, metrics, weight],
  );

  const defaultText = t("settings.desktopLyrics.fontDefault");
  const resetLabel = (field: string) =>
    t("settings.lyricsText.resetField", { field });
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  const labels = {
    fontSize: t("settings.desktopLyrics.fontSize"),
    fontWeight: t("settings.desktopLyrics.fontWeight"),
    letterSpacing: t("settings.desktopLyrics.letterSpacing"),
    lineHeight: t("settings.desktopLyrics.lineHeight"),
    textColor: t("settings.desktopLyrics.textColor"),
    highlightColor: t("settings.desktopLyrics.highlightColor"),
  };

  return (
    <div className="space-y-4">
      {/* The preview and the font under it, in one frame. */}
      <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
        <LyricsTextPreview
          surface={surface}
          style={style}
          fontFamily={font.fontFamily}
        />
        <DesktopLyricsFontBar
          family={drawnFamily}
          weight={weight}
          fontFamily={font.fontFamily}
          missing={font.missing}
          disabled={!ready}
          onOpen={() => setFontAtOpen(style.fontFamily)}
        />
      </div>

      <fieldset
        disabled={!ready}
        className="grid grid-cols-1 gap-x-6 gap-y-3 @xl:grid-cols-2 disabled:opacity-60"
      >
        <legend className="sr-only">
          {t("settings.organization.groups.lyricsText")}
        </legend>
        <OptionalColorField
          label={labels.highlightColor}
          value={style.highlightColor}
          resting={RESTING_SUNG}
          defaultText={defaultText}
          resetLabel={resetLabel(labels.highlightColor)}
          onChange={(highlightColor) => update({ highlightColor })}
        />
        <OptionalColorField
          label={labels.textColor}
          value={style.textColor}
          resting={RESTING_UNSUNG}
          defaultText={defaultText}
          resetLabel={resetLabel(labels.textColor)}
          onChange={(textColor) => update({ textColor })}
        />
        <OptionalRangeField
          label={labels.fontSize}
          value={style.fontSize}
          resting={metrics.size}
          valueText={`${style.fontSize ?? metrics.size}px`}
          defaultText={defaultText}
          resetLabel={resetLabel(labels.fontSize)}
          min={metrics.sizeMin}
          max={metrics.sizeMax}
          step={1}
          onChange={(fontSize) => update({ fontSize })}
        />
        <OptionalRangeField
          label={labels.fontWeight}
          value={style.fontWeight}
          resting={metrics.weight}
          valueText={String(weight)}
          defaultText={defaultText}
          resetLabel={resetLabel(labels.fontWeight)}
          min={LYRICS_FONT_WEIGHT_MIN}
          max={LYRICS_FONT_WEIGHT_MAX}
          step={LYRICS_FONT_WEIGHT_STEP}
          onChange={(fontWeight) => update({ fontWeight })}
        />
        <OptionalRangeField
          label={labels.letterSpacing}
          value={style.letterSpacing}
          resting={0}
          valueText={percent(style.letterSpacing ?? 0)}
          defaultText={defaultText}
          resetLabel={resetLabel(labels.letterSpacing)}
          min={LYRICS_LETTER_SPACING_MIN}
          max={LYRICS_LETTER_SPACING_MAX}
          step={LYRICS_LETTER_SPACING_STEP}
          onChange={(letterSpacing) => update({ letterSpacing })}
        />
        <OptionalRangeField
          label={labels.lineHeight}
          value={style.lineHeight}
          resting={metrics.lineHeight}
          valueText={(style.lineHeight ?? metrics.lineHeight).toFixed(2)}
          defaultText={defaultText}
          resetLabel={resetLabel(labels.lineHeight)}
          min={LYRICS_LINE_HEIGHT_MIN}
          max={LYRICS_LINE_HEIGHT_MAX}
          step={LYRICS_LINE_HEIGHT_STEP}
          onChange={(lineHeight) => update({ lineHeight })}
        />
      </fieldset>

      <button
        type="button"
        onClick={reset}
        disabled={!ready || isUnsetLyricsTextStyle(style)}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:hover:text-white disabled:opacity-50"
      >
        <RotateCcw size={12} aria-hidden="true" />
        {t("settings.desktopLyrics.reset")}
      </button>

      {pickingFont && (
        <FontPickerModal
          value={style.fontFamily}
          look={pickerLook}
          onSelect={(fontFamily) => update({ fontFamily })}
          onClose={() => setFontAtOpen(null)}
        />
      )}
    </div>
  );
}
