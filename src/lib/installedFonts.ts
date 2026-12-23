import {
  listFontFamilies,
  outlineFontText,
  readFontFace,
  type FontFamily,
  type FontTextOutline,
  type InstalledFontFace,
} from "./tauri/fonts";

/**
 * Drawing text in a font installed on this machine.
 *
 * Naming the family in CSS is not enough: WKWebView on macOS applies no
 * font the user installed, by any of its names. The backend lists the
 * families and hands over a face's bytes, and the face is built here as
 * a `FontFace` under a name of our own, which CSS can then ask for. A
 * face built from bytes is not a network load, so the content security
 * policy has nothing to allow.
 *
 * A face is 5 to 20 MB for a CJK font, and the webview keeps what it was
 * given for as long as the window lives. Measured on WKWebView: taking a
 * face out of `document.fonts` gives nothing back, and neither does a
 * collection; loading the same face again adds to it. So a face is
 * loaded once ({@link loadFace}) and only to set text in. What merely
 * shows a font, the picker's rows and its preview, draws from the outlines
 * ({@link fontTextOutline}) and loads nothing.
 */

let listing: Promise<FontFamily[]> | null = null;

/** The installed families. Asked of the backend once per window, and
 *  again on `refresh`. */
export function installedFonts(refresh = false): Promise<FontFamily[]> {
  if (refresh || !listing) {
    const asked = listFontFamilies(refresh);
    listing = asked;
    // A failed listing is not kept: the next caller asks again.
    asked.catch(() => {
      if (listing === asked) listing = null;
    });
  }
  return listing;
}

/** The family a stored name stands for, whatever its case. */
export function findFontFamily(
  families: FontFamily[],
  name: string,
): FontFamily | undefined {
  const wanted = name.toLowerCase();
  return families.find((family) => family.name.toLowerCase() === wanted);
}

/**
 * The face of `family` to draw `weight` with: upright, at the normal
 * width when the family has one, and the weight CSS itself would choose.
 * A variable face that covers the weight is that weight exactly.
 *
 * CSS's rule, not the nearest number: for 400 and 500 the other of the
 * two comes first, then lighter, then heavier; below 400 lighter first,
 * above 500 heavier first.
 */
export function pickFontFace(
  family: FontFamily,
  weight: number,
): InstalledFontFace | undefined {
  const upright = family.faces.filter((face) => !face.italic);
  const candidates = upright.length > 0 ? upright : family.faces;
  if (candidates.length === 0) return undefined;
  const off = (face: InstalledFontFace) => Math.abs(face.width - 5);
  const nearest = Math.min(...candidates.map(off));
  const pool = candidates.filter((face) => off(face) === nearest);

  const variable = pool.find(
    (face) =>
      face.weightAxis !== null &&
      weight >= face.weightAxis[0] &&
      weight <= face.weightAxis[1],
  );
  if (variable) return variable;

  const lighter = pool
    .filter((face) => face.weight < weight)
    .sort((a, b) => b.weight - a.weight);
  const heavier = pool
    .filter((face) => face.weight > weight)
    .sort((a, b) => a.weight - b.weight);
  const exact = pool.find((face) => face.weight === weight);
  if (exact) return exact;
  if (weight >= 400 && weight <= 500) {
    const between = heavier.find((face) => face.weight <= 500);
    return between ?? lighter[0] ?? heavier[0];
  }
  return weight < 400 ? (lighter[0] ?? heavier[0]) : (heavier[0] ?? lighter[0]);
}

/**
 * The faces of `family` to show its weights with, lightest first: the
 * upright ones at the width {@link pickFontFace} chooses among, one per
 * weight.
 */
export function fontWeightFaces(family: FontFamily): InstalledFontFace[] {
  const upright = family.faces.filter((face) => !face.italic);
  const candidates = upright.length > 0 ? upright : family.faces;
  if (candidates.length === 0) return [];
  const off = (face: InstalledFontFace) => Math.abs(face.width - 5);
  const nearest = Math.min(...candidates.map(off));
  const seen = new Set<number>();
  return candidates
    .filter((face) => off(face) === nearest)
    .sort((a, b) => a.weight - b.weight)
    .filter((face) => {
      if (seen.has(face.weight)) return false;
      seen.add(face.weight);
      return true;
    });
}

/** The faces loaded in this window, each under the name CSS asks for
 *  it by. */
const faces = new Map<string, Promise<string>>();

/**
 * Load `face` and return the family name CSS can ask for it by. A face
 * asked for again is the one already loaded: see the note at the top on
 * why none is ever dropped.
 */
export function loadFace(face: InstalledFontFace): Promise<string> {
  const known = faces.get(face.id);
  if (known) return known;
  // The id is hexadecimal, so the name needs no escaping in CSS.
  const alias = `wf-font-${face.id}`;
  const asked = readFontFace(face.id).then(async (bytes) => {
    const built = new FontFace(alias, bytes, {
      // A variable face answers for its axis. A static one answers for
      // every weight, so asking it for a bold it does not have draws the
      // face as it is rather than a smeared copy of it.
      weight: face.weightAxis
        ? `${face.weightAxis[0]} ${face.weightAxis[1]}`
        : "1 1000",
      style: "normal",
    });
    await built.load();
    document.fonts.add(built);
    return alias;
  });
  // A face that failed is asked for again next time.
  asked.catch(() => {
    if (faces.get(face.id) === asked) faces.delete(face.id);
  });
  faces.set(face.id, asked);
  return asked;
}

interface KeptOutline {
  asked: Promise<FontTextOutline | null>;
  /** Set once `asked` has answered. */
  answer?: FontTextOutline | null;
}

/** Outlines asked for, the oldest first. A few kilobytes each. */
const outlines = new Map<string, KeptOutline>();
const OUTLINES_MAX = 400;

const outlineKey = (face: InstalledFontFace, text: string, tracking: number) =>
  `${face.id}\n${tracking}\n${text}`;

/**
 * `text` as `face` draws it, as a path, or `null` when the face cannot
 * draw all of it. `tracking` sets the characters apart, in thousandths
 * of an em. Kept, so a list scrolled back shows at once what it showed
 * before.
 */
export function fontTextOutline(
  face: InstalledFontFace,
  text: string,
  tracking = 0,
): Promise<FontTextOutline | null> {
  const key = outlineKey(face, text, tracking);
  const known = outlines.get(key);
  if (known) return known.asked;
  const kept: KeptOutline = {
    asked: outlineFontText(face.id, text, tracking),
  };
  kept.asked.then(
    (answer) => {
      kept.answer = answer;
    },
    () => {
      if (outlines.get(key) === kept) outlines.delete(key);
    },
  );
  outlines.set(key, kept);
  if (outlines.size > OUTLINES_MAX) {
    const oldest = outlines.keys().next();
    if (!oldest.done) outlines.delete(oldest.value);
  }
  return kept.asked;
}

/** What {@link fontTextOutline} answered for `text`, when it already
 *  has: `undefined` while nothing is known. */
export function knownFontTextOutline(
  face: InstalledFontFace,
  text: string,
  tracking = 0,
): FontTextOutline | null | undefined {
  return outlines.get(outlineKey(face, text, tracking))?.answer;
}

/** The `font-family` that draws in a loaded face, falling back on the
 *  skin's own font for what the face has no glyph for. */
export function fontFamilyCss(alias: string): string {
  return `"${alias}", var(--skin-font-body)`;
}
