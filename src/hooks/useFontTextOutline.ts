import { useEffect, useState } from "react";

import { fontTextOutline, knownFontTextOutline } from "../lib/installedFonts";
import type { FontTextOutline, InstalledFontFace } from "../lib/tauri/fonts";

/**
 * `text` as `face` draws it, asked for once `face` and `text` have stayed
 * the same for `delayMs`: a row scrolled past, or a font the pointer only
 * crossed, is not worth the question.
 *
 * `undefined` while the answer is not known, `null` when the face cannot
 * draw all of `text` (or there is nothing to ask): the caller then writes
 * it in a font of its own.
 *
 * The outline, not the font. A face loaded into the page stays in its
 * memory until the window closes, and a picker shows several hundred.
 */
export function useFontTextOutline(
  face: InstalledFontFace | undefined,
  text: string | null,
  tracking = 0,
  delayMs = 0,
): FontTextOutline | null | undefined {
  const key = face && text !== null ? `${face.id}\n${tracking}\n${text}` : null;
  const [asked, setAsked] = useState<{
    key: string;
    outline: FontTextOutline | null;
  } | null>(null);

  useEffect(() => {
    if (!face || text === null || key === null) return;
    if (knownFontTextOutline(face, text, tracking) !== undefined) return;
    let wanted = true;
    const timer = window.setTimeout(() => {
      fontTextOutline(face, text, tracking).then(
        (outline) => {
          if (wanted) setAsked({ key, outline });
        },
        (err: unknown) => {
          // The caller's own font takes over: the text is still readable.
          console.warn("[useFontTextOutline] outline failed", err);
          if (wanted) setAsked({ key, outline: null });
        },
      );
    }, delayMs);
    return () => {
      wanted = false;
      window.clearTimeout(timer);
    };
  }, [face, text, tracking, delayMs, key]);

  if (!face || text === null) return null;
  const known = knownFontTextOutline(face, text, tracking);
  if (known !== undefined) return known;
  return asked && asked.key === key ? asked.outline : undefined;
}
