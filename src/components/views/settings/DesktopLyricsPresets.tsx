import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, X } from "lucide-react";

import {
  BUILT_IN_DESKTOP_LYRICS_PRESETS,
  PRESETS_MAX,
  PRESET_NAME_MAX,
  useDesktopLyricsPresets,
} from "../../../hooks/useDesktopLyricsPresets";
import {
  desktopLyricsLook,
  sameDesktopLyricsLook,
  type DesktopLyricsLook,
} from "../../../hooks/useDesktopLyricsStyle";

/**
 * The presets of the desktop lyrics card: the ones WaveFlow comes with,
 * then the user's own, and a field to save the current look under a name.
 *
 * A preset is applied by its button and is "pressed" while the style
 * still matches it, so the row also says where the current look came
 * from. It sets the look only: what the window shows (translation, next
 * line, progress bar, hiding while paused) is not part of one.
 *
 * A preset WaveFlow comes with is a look for whatever family is in use:
 * the family is the user's own choice, and one click on a set of colours
 * should not undo it. A preset the user saved holds the family it was
 * saved with, since that one they chose for it.
 */
export function DesktopLyricsPresets({
  style,
  disabled,
  onApply,
}: {
  style: DesktopLyricsLook;
  disabled: boolean;
  onApply: (look: DesktopLyricsLook) => void;
}) {
  const { t } = useTranslation();
  const { presets, ready, save, remove } = useDesktopLyricsPresets();
  const [name, setName] = useState("");
  const titleId = useId();
  const current = desktopLyricsLook(style);
  const inert = disabled || !ready;

  const trimmed = name.trim();
  const replaces = presets.some(
    (preset) => preset.name.toLocaleLowerCase() === trimmed.toLocaleLowerCase(),
  );
  // A name already taken updates that preset, so it is still allowed when
  // the list is full.
  const canSave =
    !inert && trimmed !== "" && (replaces || presets.length < PRESETS_MAX);

  return (
    <div className="space-y-2">
      <div>
        <span
          id={titleId}
          className="block text-sm font-medium text-zinc-900 dark:text-white"
        >
          {t("settings.desktopLyrics.presets.title")}
        </span>
        <span className="block text-xs mt-0.5 settings-description">
          {t("settings.desktopLyrics.presets.subtitle")}
        </span>
      </div>

      <ul aria-labelledby={titleId} className="flex flex-wrap gap-2">
        {BUILT_IN_DESKTOP_LYRICS_PRESETS.map((preset) => {
          const look = { ...preset.look, fontFamily: current.fontFamily };
          return (
            <PresetChip
              key={preset.id}
              name={t(`settings.desktopLyrics.presets.names.${preset.id}`)}
              look={look}
              active={sameDesktopLyricsLook(current, look)}
              disabled={inert}
              onApply={() => onApply(look)}
            />
          );
        })}
        {presets.map((preset) => (
          <PresetChip
            key={preset.id}
            name={preset.name}
            look={preset.look}
            active={sameDesktopLyricsLook(current, preset.look)}
            disabled={inert}
            onApply={() => onApply(preset.look)}
            removeLabel={t("settings.desktopLyrics.presets.delete", {
              name: preset.name,
            })}
            onRemove={() => remove(preset.id)}
          />
        ))}
      </ul>

      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!canSave) return;
          save(trimmed, current);
          setName("");
        }}
      >
        <input
          type="text"
          value={name}
          maxLength={PRESET_NAME_MAX}
          disabled={inert}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("settings.desktopLyrics.presets.namePlaceholder")}
          aria-label={t("settings.desktopLyrics.presets.namePlaceholder")}
          className="flex-1 min-w-40 px-3 py-2 rounded-xl border border-zinc-200 bg-white text-sm text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={!canSave}
          className="px-4 py-2 rounded-xl border border-zinc-200 bg-white text-sm font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {t("settings.desktopLyrics.presets.save")}
        </button>
      </form>
    </div>
  );
}

function PresetChip({
  name,
  look,
  active,
  disabled,
  onApply,
  removeLabel,
  onRemove,
}: {
  name: string;
  look: DesktopLyricsLook;
  active: boolean;
  disabled: boolean;
  onApply: () => void;
  removeLabel?: string;
  onRemove?: () => void;
}) {
  return (
    <li
      className={`flex items-center rounded-full bg-zinc-100 dark:bg-zinc-800 text-sm text-zinc-800 dark:text-zinc-200 ${
        active ? "ring-2 ring-emerald-500" : ""
      }`}
    >
      <button
        type="button"
        aria-pressed={active}
        disabled={disabled}
        onClick={onApply}
        className={`flex items-center gap-2 rounded-full py-1 ps-1.5 ${
          onRemove ? "pe-1.5" : "pe-3"
        } hover:bg-zinc-200 dark:hover:bg-zinc-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50`}
      >
        {/* The two colours of the look, sung then not yet sung, on the
            dark ground the preview uses: a pale pair would vanish on the
            chip's own. */}
        <span
          aria-hidden="true"
          className="flex h-5 w-5 shrink-0 items-center justify-center gap-px rounded-full bg-zinc-700"
        >
          <span
            className="h-2.5 w-1 rounded-full"
            style={{ backgroundColor: look.highlightColor }}
          />
          <span
            className="h-2.5 w-1 rounded-full"
            style={{ backgroundColor: look.textColor }}
          />
        </span>
        <span className="max-w-40 truncate">{name}</span>
        {/* The mark as well as the ring: a ring alone is a colour-only
            cue. */}
        {active && <Check size={12} strokeWidth={3} aria-hidden="true" />}
      </button>
      {onRemove && (
        <button
          type="button"
          disabled={disabled}
          onClick={onRemove}
          aria-label={removeLabel}
          title={removeLabel}
          className="me-1 p-1 rounded-full text-zinc-500 hover:bg-zinc-200 hover:text-zinc-800 dark:hover:bg-zinc-700 dark:hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50"
        >
          <X size={12} aria-hidden="true" />
        </button>
      )}
    </li>
  );
}
