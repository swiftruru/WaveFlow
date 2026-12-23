import { useCallback, useMemo } from "react";

import { useInstalledFont } from "./useInstalledFont";
import { useProfileSetting } from "./useProfileSetting";
import {
  LYRICS_SURFACE_METRICS,
  LYRICS_TEXT_STYLE_EVENTS,
  LYRICS_TEXT_STYLE_KEYS,
  UNSET_LYRICS_TEXT_STYLE,
  lyricsTextAttributes,
  parseLyricsTextStyle,
  type LyricsSurface,
  type LyricsTextAttributes,
  type LyricsTextStyle,
} from "../lib/lyricsTextStyle";

/** One parser per view, declared once: `useProfileSetting` wants a stable
 *  one, and a view's size is kept inside that view's bounds. */
const PARSERS: Record<LyricsSurface, (raw: string | null) => LyricsTextStyle> =
  {
    immersive: (raw) => parseLyricsTextStyle("immersive", raw),
    panel: (raw) => parseLyricsTextStyle("panel", raw),
    mini: (raw) => parseLyricsTextStyle("mini", raw),
  };

const serialize = (style: LyricsTextStyle) => JSON.stringify(style);

/**
 * A lyrics view's own text style, per profile:
 * `profile_setting['ui.<view>_lyrics_style']`. Edited in Settings and read
 * by the view, which may be in another window (the mini-player): the
 * cross-window notice, like the concurrency and the profile isolation,
 * comes from [`useProfileSetting`](./useProfileSetting.ts).
 */
export function useLyricsTextStyle(surface: LyricsSurface) {
  const { value, ready, setValue } = useProfileSetting<LyricsTextStyle>({
    key: LYRICS_TEXT_STYLE_KEYS[surface],
    defaultValue: UNSET_LYRICS_TEXT_STYLE,
    parse: PARSERS[surface],
    serialize,
    valueType: "json",
    event: LYRICS_TEXT_STYLE_EVENTS[surface],
    label: `useLyricsTextStyle(${surface})`,
  });

  const update = useCallback(
    (patch: Partial<LyricsTextStyle>) => {
      void setValue((previous) => ({ ...previous, ...patch }));
    },
    [setValue],
  );

  const reset = useCallback(() => {
    void setValue(UNSET_LYRICS_TEXT_STYLE);
  }, [setValue]);

  return { style: value, ready, update, reset };
}

/**
 * What a lyrics view spreads on its root so that
 * `styles/lyrics-text-style.css` draws its lines the user's way: nothing
 * at all while no field is set.
 *
 * One face per view. A chosen family is loaded in the face nearest the
 * chosen weight, or the view's usual one, and every line of the view is
 * drawn in it: a second face for the lighter lines around the sung one
 * would be another 5 to 20 MB the window never gives back
 * ([`installedFonts.ts`](../lib/installedFonts.ts)).
 */
export function useLyricsTextAttributes(
  surface: LyricsSurface,
): LyricsTextAttributes {
  const { style } = useLyricsTextStyle(surface);
  const font = useInstalledFont(
    style.fontFamily,
    style.fontWeight ?? LYRICS_SURFACE_METRICS[surface].weight,
  );
  return useMemo(
    () => lyricsTextAttributes(surface, style, font.fontFamily),
    [surface, style, font.fontFamily],
  );
}
