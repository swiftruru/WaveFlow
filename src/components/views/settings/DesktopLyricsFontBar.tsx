import { useEffect, useId, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";

import { fontDisplayNames } from "../../../lib/fontPicker";
import {
  findFontFamily,
  installedFonts,
  pickFontFace,
} from "../../../lib/installedFonts";
import type { FontFamily } from "../../../lib/tauri/fonts";
import { FontWeights } from "./FontPickerPreview";

/**
 * The font the lyrics are set in, as a bar under the card's preview: its
 * name written in the font itself, the name it has in the other language
 * beside it, and its weights, the one the lyrics take marked. The whole
 * bar opens the font picker.
 *
 * Under the preview and not among the sliders: the font is the choice
 * the rest of the look is made around, a built-in preset keeps it, and
 * it is seen in the two lines right above.
 */
export function DesktopLyricsFontBar({
  family,
  weight,
  fontFamily,
  missing,
  disabled,
  onOpen,
}: {
  /** The family's stored name, or empty for the default font. */
  family: string;
  /** The weight the lyrics are drawn at. */
  weight: number;
  /** The CSS `font-family` that draws in the family, once loaded. */
  fontFamily: string | undefined;
  /** Whether the family is not installed (any more). */
  missing: boolean;
  disabled: boolean;
  onOpen: () => void;
}) {
  const { t, i18n } = useTranslation();
  const labelId = useId();
  const valueId = useId();
  // The family as the font files describe it: its names and its faces.
  // Not asked for the default font, which needs no listing of the fonts.
  const [found, setFound] = useState<FontFamily | null>(null);
  useEffect(() => {
    if (family === "") return;
    let wanted = true;
    installedFonts().then(
      (list) => {
        if (wanted) setFound(findFontFamily(list, family) ?? null);
      },
      // The stored name is shown alone: the bar still opens the picker.
      () => undefined,
    );
    return () => {
      wanted = false;
    };
  }, [family]);
  const known =
    family !== "" && found?.name.toLowerCase() === family.toLowerCase()
      ? found
      : null;
  const names =
    family === ""
      ? {
          main: t("settings.desktopLyrics.fontDefault"),
          other: t("settings.desktopLyrics.fontPicker.defaultHint"),
        }
      : known
        ? fontDisplayNames(known, i18n.language)
        : { main: family, other: undefined };
  const drawn: CSSProperties | undefined =
    family !== "" && fontFamily ? { fontFamily } : undefined;

  return (
    <div className="bg-zinc-50 text-sm dark:bg-zinc-800/40">
      <div
        className={`relative flex min-h-[4.125rem] items-center gap-3 px-4 py-2.5 transition-colors ${
          disabled ? "opacity-60" : "hover:bg-zinc-100 dark:hover:bg-zinc-800"
        }`}
      >
        {/* As tall with the default font, which shows no weights, as with
            a family: the card under it does not move when the font
            changes. */}
        <span className="flex min-w-0 flex-1 items-baseline gap-3">
          <span id={labelId} className="shrink-0 text-zinc-500">
            {t("settings.desktopLyrics.font")}
          </span>
          <span
            id={valueId}
            dir="auto"
            className="truncate text-base text-zinc-900 dark:text-zinc-100"
            style={drawn}
          >
            {names.main}
          </span>
          {names.other && (
            <span dir="auto" className="truncate text-xs text-zinc-500">
              {names.other}
            </span>
          )}
        </span>
        {known && (
          <FontWeights
            family={known}
            used={pickFontFace(known, weight)}
            label={t("settings.desktopLyrics.fontPicker.weights")}
          />
        )}
        <ChevronRight
          size={16}
          aria-hidden="true"
          className="shrink-0 text-zinc-400 rtl:rotate-180"
        />
        {/* Over the whole bar, named by the label and the value under
            it: a click anywhere opens the picker, the weights stay a
            list of their own, and the focus ring goes round the bar. It
            is drawn inside the edge, where the frame does not cut it. */}
        <button
          type="button"
          onClick={onOpen}
          disabled={disabled}
          aria-haspopup="dialog"
          aria-labelledby={`${labelId} ${valueId}`}
          style={{ outlineOffset: -2 }}
          className="absolute inset-0 disabled:cursor-not-allowed"
        />
      </div>
      {missing && (
        <p className="settings-description px-4 pb-2.5 text-xs">
          {t("settings.desktopLyrics.fontMissing")}
        </p>
      )}
    </div>
  );
}
