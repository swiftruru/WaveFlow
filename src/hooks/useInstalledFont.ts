import { useEffect, useRef, useState } from "react";

import {
  findFontFamily,
  fontFamilyCss,
  installedFonts,
  loadFace,
  pickFontFace,
} from "../lib/installedFonts";

interface Loaded {
  /** The family the face was loaded for. */
  family: string;
  /** The face's id. */
  id: string;
  alias: string;
}

/** Families looked for a second time already: a name that is not
 *  installed is asked of a fresh listing once, not on every render. */
const lookedAgain = new Set<string>();

/** How long a new choice must stand before its face is loaded, once a
 *  face is on screen. A loaded face stays in the window's memory, and a
 *  weight slider dragged across a family of nine files would otherwise
 *  load all nine for the one it stops on. */
const SETTLE_MS = 250;

/**
 * The `font-family` that draws text in an installed font, by the name a
 * setting stores. `family` empty asks for nothing: the caller keeps the
 * font it inherits.
 *
 * `fontFamily` is `undefined` until the face is loaded, and stays the
 * last one loaded while the next loads, so a change of weight or of
 * family goes from one face to the other without a moment in the
 * default font between them. `missing` says the family is not installed
 * (any more): the text is drawn in the default font, and the caller can
 * say why.
 */
export function useInstalledFont(
  family: string,
  weight: number,
): { fontFamily: string | undefined; missing: boolean } {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const shown = useRef<Loaded | null>(null);

  useEffect(() => {
    if (family === "") return;
    let active = true;
    const show = (next: Loaded | null) => {
      shown.current = next;
      setLoaded(next);
    };
    const load = async () => {
      let face;
      try {
        let found = findFontFamily(await installedFonts(), family);
        if (!found && !lookedAgain.has(family)) {
          // Installed since the listing was made, perhaps.
          lookedAgain.add(family);
          found = findFontFamily(await installedFonts(true), family);
        }
        face = found && pickFontFace(found, weight);
      } catch (err) {
        console.warn("[useInstalledFont] listing failed", err);
        return;
      }
      if (!active) return;
      if (!face) {
        show(null);
        setMissing(family);
        return;
      }
      if (shown.current?.id === face.id) {
        setMissing(null);
        return;
      }
      try {
        const alias = await loadFace(face);
        if (!active) return;
        show({ family, id: face.id, alias });
        setMissing(null);
      } catch (err) {
        console.warn("[useInstalledFont] face failed to load", err);
        if (active) {
          show(null);
          setMissing(family);
        }
      }
    };
    const timer = window.setTimeout(
      () => void load(),
      shown.current ? SETTLE_MS : 0,
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [family, weight]);

  if (family === "") return { fontFamily: undefined, missing: false };
  return {
    fontFamily: loaded ? fontFamilyCss(loaded.alias) : undefined,
    missing: missing === family,
  };
}
