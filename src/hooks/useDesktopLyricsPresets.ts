import { useCallback } from "react";

import { useProfileSetting } from "./useProfileSetting";
import {
  DEFAULT_DESKTOP_LYRICS_STYLE,
  desktopLyricsLook,
  parseStyle,
  type DesktopLyricsLook,
} from "./useDesktopLyricsStyle";

/** A look the user saved under a name of their own. */
export interface DesktopLyricsPreset {
  id: string;
  name: string;
  look: DesktopLyricsLook;
}

export const PRESET_NAME_MAX = 40;
/** Past this the row of presets stops being something to pick from. */
export const PRESETS_MAX = 24;

const DEFAULT_LOOK = desktopLyricsLook(DEFAULT_DESKTOP_LYRICS_STYLE);

/**
 * The presets WaveFlow comes with, named in `settings.desktopLyrics.presets.names`.
 * The first is the default look, so the row always has a way back that
 * does not touch what the window shows, which "Reset appearance" does.
 *
 * The family of these looks is not applied: the row draws each of them in
 * the family in use, so choosing one keeps the font the user picked.
 */
export const BUILT_IN_DESKTOP_LYRICS_PRESETS = [
  { id: "emerald", look: DEFAULT_LOOK },
  {
    // Pale text that fills with a deeper shade of itself, inside a light
    // outline and with a soft edge: quiet on a light desktop, and the
    // outline keeps it legible on a dark one.
    id: "dustyRose",
    look: {
      ...DEFAULT_LOOK,
      letterSpacing: 0.04,
      lineHeight: 1.5,
      textColor: "#e3d2cc",
      highlightColor: "#a47c74",
      outlineColor: "#ffffff",
      secondLineScale: 0.7,
      secondLineOpacity: 1,
      fillSoftness: 0.6,
    },
  },
  {
    id: "amber",
    look: {
      ...DEFAULT_LOOK,
      fontWeight: 800,
      highlightColor: "#fbbf24",
      outlineWidth: 3,
    },
  },
] as const satisfies ReadonlyArray<{ id: string; look: DesktopLyricsLook }>;

export type BuiltInPresetId =
  (typeof BUILT_IN_DESKTOP_LYRICS_PRESETS)[number]["id"];

const KEY = "ui.desktop_lyrics_presets";

/** Window event `useProfileSetting` re-reads on, within one webview. */
export const DESKTOP_LYRICS_PRESETS_EVENT =
  "waveflow:desktop-lyrics-presets-changed";

const NONE: readonly DesktopLyricsPreset[] = [];

/** Entry by entry: a bad one is dropped and the others are kept, and each
 *  look is read field by field like the style itself, so a preset saved by
 *  an older build gets the defaults for what it did not know. */
export function parsePresets(
  raw: string | null,
): readonly DesktopLyricsPreset[] {
  if (raw == null) return NONE;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return NONE;
  }
  if (!Array.isArray(parsed)) return NONE;
  const presets: DesktopLyricsPreset[] = [];
  const seen = new Set<string>();
  for (const entry of parsed) {
    if (typeof entry !== "object" || entry === null) continue;
    const { id, name, look } = entry as Record<string, unknown>;
    if (typeof id !== "string" || id === "" || seen.has(id)) continue;
    if (typeof name !== "string") continue;
    const trimmed = name.trim().slice(0, PRESET_NAME_MAX);
    if (trimmed === "" || typeof look !== "object" || look === null) continue;
    seen.add(id);
    presets.push({
      id,
      name: trimmed,
      look: desktopLyricsLook(parseStyle(JSON.stringify(look))),
    });
    if (presets.length === PRESETS_MAX) break;
  }
  return presets;
}

/**
 * The looks the user saved for the desktop lyrics window,
 * `profile_setting['ui.desktop_lyrics_presets']`.
 *
 * Not in the settings registry, on purpose: these are things the user
 * made, not a preference with a default to go back to, and "Reset" on the
 * Lyrics page must not delete them.
 */
export function useDesktopLyricsPresets() {
  const { value, ready, setValue } = useProfileSetting<
    readonly DesktopLyricsPreset[]
  >({
    key: KEY,
    defaultValue: NONE,
    parse: parsePresets,
    serialize: (presets) => JSON.stringify(presets),
    valueType: "json",
    event: DESKTOP_LYRICS_PRESETS_EVENT,
    label: "useDesktopLyricsPresets",
  });

  /** Saving under a name already taken replaces that preset: the way to
   *  update one. Past {@link PRESETS_MAX} a new name is not added. */
  const save = useCallback(
    (name: string, look: DesktopLyricsLook) => {
      const trimmed = name.trim().slice(0, PRESET_NAME_MAX);
      if (trimmed === "") return;
      const wanted = trimmed.toLocaleLowerCase();
      void setValue((previous) => {
        const existing = previous.find(
          (preset) => preset.name.toLocaleLowerCase() === wanted,
        );
        if (existing) {
          return previous.map((preset) =>
            preset === existing ? { ...preset, name: trimmed, look } : preset,
          );
        }
        if (previous.length >= PRESETS_MAX) return previous;
        return [...previous, { id: crypto.randomUUID(), name: trimmed, look }];
      });
    },
    [setValue],
  );

  const remove = useCallback(
    (id: string) => {
      void setValue((previous) =>
        previous.filter((preset) => preset.id !== id),
      );
    },
    [setValue],
  );

  return { presets: value, ready, save, remove };
}
