import type {
  FontCoverage,
  FontFamily,
  FontScript,
  FontShape,
} from "./tauri/fonts";

/**
 * How the font picker sorts several hundred installed families into
 * something that can be read: by the writing a family sets, then by how
 * its strokes end. No drawing here, only the order of things.
 */

/** A writing with a tab of its own. Families of another one, and symbol
 *  fonts, are under `all` only. */
export type FontScriptTab = Exclude<FontScript, "other">;
export type FontTab = "suggested" | FontScriptTab | "all";
/** What a heading in the list stands for: a writing in the suggestions,
 *  a shape in a writing's tab. */
export type FontGroup = FontScriptTab | FontShape;

export type FontRow =
  /** The way back to the interface font. */
  | { kind: "default" }
  | { kind: "header"; group: FontGroup }
  | { kind: "font"; family: FontFamily };

const SCRIPT_TABS: readonly FontScriptTab[] = ["zh", "ja", "ko", "latin"];
const SHAPES: readonly FontShape[] = ["sans", "serif", "script", "unknown"];

/** The weight a face reads as bold from. */
const BOLD_FROM = 600;

/** Whether `family` has an upright face that reads as bold. */
export function hasBoldFace(family: FontFamily): boolean {
  return family.faces.some(
    (face) =>
      !face.italic &&
      (face.weight >= BOLD_FROM ||
        (face.weightAxis !== null && face.weightAxis[1] >= BOLD_FROM)),
  );
}

/**
 * Whether `family` is one to offer first for lyrics: plain or rounded
 * strokes, and a bold face. Lyrics are read at a glance, over a cover or
 * over the desktop, where thin strokes and serifs break up.
 *
 * A family whose file does not say how it looks is not suggested. It is
 * still under its writing and under `all`.
 */
export function isSuggestedFont(family: FontFamily): boolean {
  return (
    family.script !== "other" && family.shape === "sans" && hasBoldFace(family)
  );
}

/** The tab `family` is found under first, `undefined` being the default
 *  font. */
export function tabOfFont(family: FontFamily | undefined): FontTab {
  if (!family || isSuggestedFont(family)) return "suggested";
  return family.script === "other" ? "all" : family.script;
}

/** The tabs worth showing for `families`: no tab of a writing nothing
 *  installed sets. */
export function fontTabs(families: FontFamily[]): FontTab[] {
  const tabs: FontTab[] = [];
  if (families.some(isSuggestedFont)) tabs.push("suggested");
  for (const script of SCRIPT_TABS) {
    if (families.some((family) => family.script === script)) tabs.push(script);
  }
  tabs.push("all");
  return tabs;
}

/**
 * The writing to put first: the one of the font in use when that is
 * Chinese, Japanese or Korean, else the first of those among `languages`
 * (the interface's, then the system's), else Latin. Someone who reads
 * Chinese on an English system is common; the reverse is not.
 */
export function preferredFontScript(
  current: FontFamily | undefined,
  languages: readonly string[],
): FontScriptTab {
  if (current && current.script !== "other" && current.script !== "latin") {
    return current.script;
  }
  for (const language of languages) {
    const primary = language.toLowerCase().split("-")[0];
    if (primary === "zh" || primary === "ja" || primary === "ko") {
      return primary;
    }
  }
  return "latin";
}

/** Which Chinese `languages` ask for, or `null` when none of them is
 *  Chinese. */
export function chineseForm(
  languages: readonly string[],
): "zh-Hant" | "zh-Hans" | null {
  for (const language of languages) {
    const parts = language.toLowerCase().split("-");
    if (parts[0] !== "zh") continue;
    const traditional = ["hant", "tw", "hk", "mo"].some((part) =>
      parts.includes(part),
    );
    return traditional ? "zh-Hant" : "zh-Hans";
  }
  return null;
}

/**
 * The rows of `tab`. The suggestions are grouped by writing, `preferred`
 * first; a writing's tab by shape, the plain faces first; `all` is every
 * family by name.
 */
export function fontRows(
  families: FontFamily[],
  tab: FontTab,
  preferred: FontScriptTab,
): FontRow[] {
  const rows: FontRow[] = [{ kind: "default" }];
  const add = (group: FontGroup, found: FontFamily[]) => {
    if (found.length === 0) return;
    rows.push({ kind: "header", group });
    for (const family of found) rows.push({ kind: "font", family });
  };
  if (tab === "all") {
    for (const family of families) rows.push({ kind: "font", family });
  } else if (tab === "suggested") {
    const suggested = families.filter(isSuggestedFont);
    const scripts = [
      preferred,
      ...SCRIPT_TABS.filter((script) => script !== preferred),
    ];
    for (const script of scripts) {
      add(
        script,
        suggested.filter((family) => family.script === script),
      );
    }
  } else {
    const written = families.filter((family) => family.script === tab);
    for (const shape of SHAPES) {
      add(
        shape,
        written.filter((family) => family.shape === shape),
      );
    }
  }
  return rows;
}

/** `text` folded for comparing: case, width and spaces set aside, so
 *  "notosans" finds "Noto Sans" and full-width letters find half-width. */
function fold(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
}

/** The families one of whose names holds `query`, whatever their tab. */
export function searchFonts(families: FontFamily[], query: string): FontRow[] {
  const wanted = fold(query);
  return families
    .filter(
      (family) =>
        fold(family.name).includes(wanted) ||
        family.localized.some((name) => fold(name.name).includes(wanted)),
    )
    .map((family) => ({ kind: "font", family }));
}

/**
 * The name to show `family` by to someone reading `language`, and the
 * other one to put beside it: a font is looked for by the name its
 * reader knows, and recognised by the other.
 */
export function fontDisplayNames(
  family: FontFamily,
  language: string,
): { main: string; other: string | undefined } {
  const primary = language.split("-")[0];
  const own =
    family.localized.find((name) => name.lang === language) ??
    family.localized.find((name) => name.lang.split("-")[0] === primary);
  if (own) return { main: own.name, other: family.name };
  return {
    main: family.name,
    other: family.localized.find((name) => name.lang !== "")?.name,
  };
}

/** The Chinese a family is shown in: the one it has, and `form` when it
 *  has both. */
function chineseOf(
  family: FontFamily,
  form: "zh-Hant" | "zh-Hans" | null,
): FontCoverage {
  const has = (covered: FontCoverage) => family.covers.includes(covered);
  if (has("zh-Hant") && has("zh-Hans")) return form ?? "zh-Hant";
  return has("zh-Hans") ? "zh-Hans" : "zh-Hant";
}

/**
 * A few characters to draw in `family` on its row, in the writing it was
 * made for: a family is chosen for how it sets lyrics, and its own name
 * says little about that. `null` for a family of symbols or of a writing
 * without a sample here, whose row shows its name alone.
 */
export function fontSample(
  family: FontFamily,
  form: "zh-Hant" | "zh-Hans" | null,
): string | null {
  const latin = family.covers.includes("latin") ? "Lyrics" : "";
  const word = {
    zh: chineseOf(family, form) === "zh-Hans" ? "歌词" : "歌詞",
    ja: "うた",
    ko: "가사",
    latin: "",
    other: "",
  }[family.script];
  const sample = [word, latin].filter((part) => part !== "").join(" ");
  return sample === "" ? null : sample;
}

/**
 * Two lines to preview `family` with, the way a lyrics window shows a
 * line and the one under it: one in the family's own writing and one in
 * English, since lyrics mix the two.
 *
 * The Chinese and the English are two lines of an original song by the
 * author of this picker, given for this use; the Japanese and the Korean
 * say the same as the Chinese.
 */
export function fontDemoLines(
  family: FontFamily | null,
  form: "zh-Hant" | "zh-Hans" | null,
): [string, string] {
  const english = "Everyone deserves to shine";
  switch (family?.script) {
    case "zh":
      return [
        chineseOf(family, form) === "zh-Hans"
          ? "每一种模样　都有它的光芒"
          : "每一種模樣　都有它的光芒",
        english,
      ];
    case "ja":
      return ["どんな姿にも　それぞれの輝き", english];
    case "ko":
      return ["모든 모습에는 저마다의 빛이 있어", english];
    default:
      return [english, "Including you"];
  }
}

/** How many families each tab holds. */
export function fontTabCounts(families: FontFamily[]): Record<FontTab, number> {
  const counts: Record<FontTab, number> = {
    suggested: 0,
    zh: 0,
    ja: 0,
    ko: 0,
    latin: 0,
    all: families.length,
  };
  for (const family of families) {
    if (isSuggestedFont(family)) counts.suggested += 1;
    if (family.script !== "other") counts[family.script] += 1;
  }
  return counts;
}

/**
 * One line of the picker's grid. The rows stay one list, which is what
 * the arrows walk and what a screen reader is told; the lines are how
 * that list is laid out, several fonts side by side.
 */
export type FontLine =
  | { kind: "header"; group: FontGroup }
  /** The default font, on a line of its own. `row` is its index. */
  | { kind: "default"; row: number }
  /** `count` fonts side by side, from the row `first`. */
  | { kind: "cards"; first: number; count: number };

/** `rows` laid out `columns` fonts to a line. A heading starts a new
 *  line, and so does what follows it. */
export function fontGrid(rows: FontRow[], columns: number): FontLine[] {
  const lines: FontLine[] = [];
  let open: { kind: "cards"; first: number; count: number } | null = null;
  rows.forEach((row, index) => {
    if (row.kind === "font") {
      if (open && open.count < columns) {
        open.count += 1;
      } else {
        open = { kind: "cards", first: index, count: 1 };
        lines.push(open);
      }
      return;
    }
    open = null;
    lines.push(
      row.kind === "header"
        ? { kind: "header", group: row.group }
        : { kind: "default", row: index },
    );
  });
  return lines;
}

/** The line the row `row` is on, or -1. */
export function fontLineOfRow(lines: FontLine[], row: number): number {
  return lines.findIndex(
    (line) =>
      (line.kind === "default" && line.row === row) ||
      (line.kind === "cards" &&
        row >= line.first &&
        row < line.first + line.count),
  );
}

/**
 * The row an arrow leads to from `row`, or `null` at an edge. `next` and
 * `previous` follow the reading order, past any heading; `up` and `down`
 * keep the column, or take the last font of a shorter line.
 */
export function fontGridStep(
  rows: FontRow[],
  lines: FontLine[],
  row: number,
  move: "next" | "previous" | "up" | "down",
): number | null {
  if (move === "next" || move === "previous") {
    const step = move === "next" ? 1 : -1;
    let found = row + step;
    while (found >= 0 && found < rows.length && rows[found].kind === "header") {
      found += step;
    }
    return found >= 0 && found < rows.length ? found : null;
  }
  const from = fontLineOfRow(lines, row);
  if (from < 0) return null;
  const here = lines[from];
  const column = here.kind === "cards" ? row - here.first : 0;
  const step = move === "down" ? 1 : -1;
  for (let at = from + step; at >= 0 && at < lines.length; at += step) {
    const line = lines[at];
    if (line.kind === "default") return line.row;
    if (line.kind === "cards") {
      return line.first + Math.min(column, line.count - 1);
    }
  }
  return null;
}

/** A character or two to show one weight of `family` with, in the
 *  writing it was made for; `null` for a family of symbols. */
export function fontWeightGlyph(family: FontFamily): string | null {
  return { zh: "永", ja: "あ", ko: "가", latin: "Aa", other: null }[
    family.script
  ];
}
