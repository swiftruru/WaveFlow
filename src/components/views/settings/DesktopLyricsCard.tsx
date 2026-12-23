import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Lock, MessageSquareQuote, RotateCcw } from "lucide-react";

import { ToggleSwitch } from "../../common/ToggleSwitch";
import { useDesktopLyricsStatus } from "../../../hooks/useDesktopLyricsStatus";
import { useInstalledFont } from "../../../hooks/useInstalledFont";
import {
  BACKGROUND_OPACITY_MAX,
  FILL_SOFTNESS_MAX,
  FILL_SOFTNESS_STEP,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  FONT_WEIGHT_MAX,
  FONT_WEIGHT_MIN,
  FONT_WEIGHT_STEP,
  LETTER_SPACING_MAX,
  LETTER_SPACING_MIN,
  LETTER_SPACING_STEP,
  LINE_HEIGHT_MAX,
  LINE_HEIGHT_MIN,
  LINE_HEIGHT_STEP,
  OUTLINE_WIDTH_MAX,
  SECOND_LINE_OPACITY_MAX,
  SECOND_LINE_OPACITY_MIN,
  SECOND_LINE_OPACITY_STEP,
  SECOND_LINE_SCALE_MAX,
  SECOND_LINE_SCALE_MIN,
  SECOND_LINE_SCALE_STEP,
  desktopLyricsSecondWeight,
  useDesktopLyricsLineStyle,
  useDesktopLyricsStyle,
  type DesktopLyricsStyle,
} from "../../../hooks/useDesktopLyricsStyle";
import { DesktopLyricsFontBar } from "./DesktopLyricsFontBar";
import { DesktopLyricsPresets } from "./DesktopLyricsPresets";
import { FontPickerModal } from "./FontPickerModal";
import { ColorField, RangeField, ToggleField } from "./LyricsStyleFields";

/** The preview's ceiling, in px: the card is narrower than the overlay,
 *  and past this a large size would show less of the line, not more. */
const PREVIEW_FONT_SIZE_MAX = 40;

/**
 * Settings → Appearance → Desktop lyrics (issue #582): open the floating
 * window, lock it, and choose how its text looks.
 *
 * The lock lives here as well as in the tray and the player bar's "⋯"
 * menu for one reason: a locked window ignores the mouse, so every place
 * that can lock it must be a place that can unlock it.
 */
export function DesktopLyricsCard() {
  const { t, i18n } = useTranslation();
  const { status, known, toggleOpen, setLocked } = useDesktopLyricsStatus();
  const { style, ready, update, reset } = useDesktopLyricsStyle();
  const previewSung = t("settings.desktopLyrics.previewSung");
  const previewUnsung = t("settings.desktopLyrics.previewUnsung");
  const previewNext = t("settings.desktopLyrics.previewNext");
  // The two rows of the preview, in the faces the overlay draws them in.
  const secondWeight = desktopLyricsSecondWeight(style.fontWeight);
  // The font in use when the picker opened, while it is open. The preview
  // lies behind the dialog then, and a face loaded stays in this window's
  // memory: the fonts tried on the way are not loaded here, only the one
  // the dialog closes on. The lyrics window follows every one of them.
  const [fontAtOpen, setFontAtOpen] = useState<string | null>(null);
  const pickingFont = fontAtOpen !== null;
  const drawnFamily = fontAtOpen ?? style.fontFamily;
  const font = useInstalledFont(drawnFamily, style.fontWeight);
  const secondFont = useInstalledFont(drawnFamily, secondWeight);
  const previewSize = Math.min(style.fontSize, PREVIEW_FONT_SIZE_MAX);
  // Shares of the font size or of the line above; said as percentages,
  // the way the background's opacity is.
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  const letterSpacingText = percent(style.letterSpacing);
  const secondLineSizeText = percent(style.secondLineScale);
  const secondLineOpacityText = percent(style.secondLineOpacity);
  const fillSoftnessText =
    style.fillSoftness === 0
      ? t("settings.desktopLyrics.fillSharp")
      : percent(style.fillSoftness);

  return (
    <section
      aria-label={t("desktopLyrics.title")}
      className="px-4 py-3 space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <span className="flex items-start gap-4 min-w-0">
          <MessageSquareQuote
            size={16}
            className="settings-row-icon"
            aria-hidden="true"
          />
          <span className="min-w-0">
            <span className="block text-sm font-medium text-zinc-900 dark:text-white">
              {t("desktopLyrics.title")}
            </span>
            <span className="block text-xs mt-0.5 settings-description">
              {t("settings.desktopLyrics.subtitle")}
            </span>
          </span>
        </span>
        <ToggleSwitch
          enabled={known ? status.open : null}
          onToggle={toggleOpen}
          label={t("desktopLyrics.title")}
        />
      </div>

      <div className="flex items-start justify-between gap-3">
        <span className="flex items-start gap-4 min-w-0">
          <Lock size={16} className="settings-row-icon" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-sm font-medium text-zinc-900 dark:text-white">
              {t("desktopLyrics.lock")}
            </span>
            <span className="block text-xs mt-0.5 settings-description">
              {t("desktopLyrics.lockHint")}
            </span>
          </span>
        </span>
        <ToggleSwitch
          enabled={known ? status.locked : null}
          onToggle={() => setLocked(!status.locked)}
          label={t("desktopLyrics.lock")}
          disabled={!status.open}
        />
      </div>

      {status.wayland && (
        <p className="text-xs settings-description">
          {t("settings.desktopLyrics.waylandNote")}
        </p>
      )}

      {/* Preview on a fixed dark ground: the overlay floats over whatever
          is on the desktop, and this is closer to that than the settings
          page's own background would be. The font is chosen right under
          it, in the same frame. */}
      <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
        <div
          aria-hidden="true"
          className="bg-zinc-800 bg-[linear-gradient(135deg,#3f3f46,#18181b)] px-4 py-5 text-center overflow-hidden"
        >
          {/* A flex column, as the overlay is: in a block the negative
              margins a tight line spacing puts on the two rows would
              collapse into one, and the rows would sit further apart here
              than in the window. */}
          <div
            className="inline-flex max-w-full flex-col rounded-lg px-3 py-2"
            style={{
              backgroundColor: `rgba(0,0,0,${style.backgroundOpacity / 100})`,
            }}
          >
            <PreviewLine
              look={style}
              text={`${previewSung} ${previewUnsung}`}
              style={{
                fontFamily: font.fontFamily,
                fontSize: previewSize,
                fontWeight: style.fontWeight,
              }}
            >
              {style.fillSoftness > 0 ? (
                // A soft edge has no place between two spans: the line is
                // drawn the way the overlay draws a word, the sung colour
                // over the other and masked, stopped part of the way.
                <span className="karaoke-word">
                  <span style={{ color: style.textColor }}>
                    {previewSung} {previewUnsung}
                  </span>
                  <span
                    className="karaoke-word__fill karaoke-word__fill--soft"
                    data-kw-dir={i18n.dir()}
                    style={
                      {
                        color: style.highlightColor,
                        "--kw-fill": "68%",
                        "--kw-soft": `${style.fillSoftness}em`,
                      } as CSSProperties
                    }
                  >
                    {previewSung} {previewUnsung}
                  </span>
                </span>
              ) : (
                <>
                  <span style={{ color: style.highlightColor }}>
                    {previewSung}
                  </span>{" "}
                  <span style={{ color: style.textColor }}>
                    {previewUnsung}
                  </span>
                </>
              )}
            </PreviewLine>
            {/* The row under the line, as the overlay draws it: the line
              spacing is the distance between the two, and one row alone
              would not show it. Shown whenever the overlay can have that
              row, which a translation fills as well as the next line. */}
            {(style.showNextLine || style.showTranslation) && (
              <PreviewLine
                look={style}
                text={previewNext}
                style={{
                  fontFamily: secondFont.fontFamily ?? font.fontFamily,
                  fontSize: Math.round(previewSize * style.secondLineScale),
                  fontWeight: secondWeight,
                  color: style.textColor,
                  opacity: style.secondLineOpacity,
                }}
              >
                {previewNext}
              </PreviewLine>
            )}
            {style.showProgress && (
              <div
                className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full"
                style={{ backgroundColor: `${style.textColor}40` }}
              >
                <div
                  className="h-full w-2/5 rounded-full"
                  style={{ backgroundColor: style.highlightColor }}
                />
              </div>
            )}
          </div>
        </div>
        <DesktopLyricsFontBar
          family={drawnFamily}
          weight={style.fontWeight}
          fontFamily={font.fontFamily}
          missing={font.missing}
          disabled={!ready}
          onOpen={() => setFontAtOpen(style.fontFamily)}
        />
      </div>

      <DesktopLyricsPresets
        style={style}
        disabled={!ready}
        onApply={(look) => update(look)}
      />

      <fieldset disabled={!ready} className="grid gap-3 @xl:grid-cols-2">
        <legend className="sr-only">
          {t("settings.organization.groups.desktopLyrics")}
        </legend>
        <RangeField
          label={t("settings.desktopLyrics.fontSize")}
          valueText={`${style.fontSize}px`}
          min={FONT_SIZE_MIN}
          max={FONT_SIZE_MAX}
          step={2}
          value={style.fontSize}
          onChange={(fontSize) => update({ fontSize })}
        />
        <RangeField
          label={t("settings.desktopLyrics.fontWeight")}
          valueText={style.fontWeight}
          min={FONT_WEIGHT_MIN}
          max={FONT_WEIGHT_MAX}
          step={FONT_WEIGHT_STEP}
          value={style.fontWeight}
          onChange={(fontWeight) => update({ fontWeight })}
        />
        <RangeField
          label={t("settings.desktopLyrics.letterSpacing")}
          valueText={letterSpacingText}
          spokenValue={letterSpacingText}
          min={LETTER_SPACING_MIN}
          max={LETTER_SPACING_MAX}
          step={LETTER_SPACING_STEP}
          value={style.letterSpacing}
          onChange={(letterSpacing) => update({ letterSpacing })}
        />
        <RangeField
          label={t("settings.desktopLyrics.lineHeight")}
          valueText={style.lineHeight}
          min={LINE_HEIGHT_MIN}
          max={LINE_HEIGHT_MAX}
          step={LINE_HEIGHT_STEP}
          value={style.lineHeight}
          onChange={(lineHeight) => update({ lineHeight })}
        />
        <ColorField
          label={t("settings.desktopLyrics.textColor")}
          value={style.textColor}
          onChange={(textColor) => update({ textColor })}
        />
        <ColorField
          label={t("settings.desktopLyrics.highlightColor")}
          value={style.highlightColor}
          onChange={(highlightColor) => update({ highlightColor })}
        />
        <RangeField
          label={t("settings.desktopLyrics.outline")}
          valueText={
            style.outlineWidth === 0
              ? t("settings.desktopLyrics.outlineNone")
              : `${style.outlineWidth}px`
          }
          min={0}
          max={OUTLINE_WIDTH_MAX}
          step={1}
          value={style.outlineWidth}
          onChange={(outlineWidth) => update({ outlineWidth })}
        />
        <ColorField
          label={t("settings.desktopLyrics.outlineColor")}
          value={style.outlineColor}
          onChange={(outlineColor) => update({ outlineColor })}
        />
        <RangeField
          label={t("settings.desktopLyrics.fillSoftness")}
          valueText={fillSoftnessText}
          spokenValue={fillSoftnessText}
          min={0}
          max={FILL_SOFTNESS_MAX}
          step={FILL_SOFTNESS_STEP}
          value={style.fillSoftness}
          onChange={(fillSoftness) => update({ fillSoftness })}
        />
        <RangeField
          label={t("settings.desktopLyrics.secondLineSize")}
          valueText={secondLineSizeText}
          spokenValue={secondLineSizeText}
          min={SECOND_LINE_SCALE_MIN}
          max={SECOND_LINE_SCALE_MAX}
          step={SECOND_LINE_SCALE_STEP}
          value={style.secondLineScale}
          onChange={(secondLineScale) => update({ secondLineScale })}
        />
        <RangeField
          label={t("settings.desktopLyrics.secondLineOpacity")}
          valueText={secondLineOpacityText}
          spokenValue={secondLineOpacityText}
          min={SECOND_LINE_OPACITY_MIN}
          max={SECOND_LINE_OPACITY_MAX}
          step={SECOND_LINE_OPACITY_STEP}
          value={style.secondLineOpacity}
          onChange={(secondLineOpacity) => update({ secondLineOpacity })}
        />
        <RangeField
          label={t("settings.desktopLyrics.background")}
          valueText={`${style.backgroundOpacity}%`}
          min={0}
          max={BACKGROUND_OPACITY_MAX}
          step={5}
          value={style.backgroundOpacity}
          onChange={(backgroundOpacity) => update({ backgroundOpacity })}
        />
        <ToggleField
          label={t("settings.desktopLyrics.showTranslation")}
          enabled={ready ? style.showTranslation : null}
          onToggle={() => update({ showTranslation: !style.showTranslation })}
        />
        <ToggleField
          label={t("settings.desktopLyrics.showNextLine")}
          enabled={ready ? style.showNextLine : null}
          onToggle={() => update({ showNextLine: !style.showNextLine })}
        />
        <ToggleField
          label={t("settings.desktopLyrics.showProgress")}
          enabled={ready ? style.showProgress : null}
          onToggle={() => update({ showProgress: !style.showProgress })}
        />
        <ToggleField
          label={t("settings.desktopLyrics.hideOnPause")}
          enabled={ready ? style.hideOnPause : null}
          onToggle={() => update({ hideOnPause: !style.hideOnPause })}
        />
      </fieldset>

      <button
        type="button"
        onClick={reset}
        disabled={!ready}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:hover:text-white disabled:opacity-50"
      >
        <RotateCcw size={12} aria-hidden="true" />
        {t("settings.desktopLyrics.reset")}
      </button>

      {pickingFont && (
        <FontPickerModal
          value={style.fontFamily}
          look={style}
          onSelect={(fontFamily) => update({ fontFamily })}
          onClose={() => setFontAtOpen(null)}
        />
      )}
    </section>
  );
}

/** A row of the preview, boxed as the overlay boxes its own: the balance
 *  for the letter spacing is read off the row once it is laid out. It
 *  carries the overlay's line class, so the sung colour's fill is given
 *  the same room here as there (`.desktop-lyrics-line` in `app.css`). */
function PreviewLine({
  look,
  text,
  style,
  children,
}: {
  look: DesktopLyricsStyle;
  text: string;
  style: CSSProperties;
  children: ReactNode;
}) {
  const ref = useRef<HTMLParagraphElement>(null);
  const lineStyle = useDesktopLyricsLineStyle(ref, look, text);
  return (
    <p
      ref={ref}
      className="desktop-lyrics-line truncate"
      style={{ ...lineStyle, ...style }}
    >
      {children}
    </p>
  );
}
