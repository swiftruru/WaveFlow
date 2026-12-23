import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Check, Search, X } from "lucide-react";

import type { DesktopLyricsStyle } from "../../../hooks/useDesktopLyricsStyle";
import { useFontTextOutline } from "../../../hooks/useFontTextOutline";
import { useModalA11y } from "../../../hooks/useModalA11y";
import { interfaceIsRtl } from "../../../lib/direction";
import {
  chineseForm,
  fontDisplayNames,
  fontGrid,
  fontGridStep,
  fontLineOfRow,
  fontRows,
  fontSample,
  fontTabCounts,
  fontTabs,
  preferredFontScript,
  searchFonts,
  tabOfFont,
  type FontGroup,
  type FontLine,
  type FontRow,
  type FontTab,
} from "../../../lib/fontPicker";
import {
  findFontFamily,
  installedFonts,
  pickFontFace,
} from "../../../lib/installedFonts";
import type { FontFamily } from "../../../lib/tauri/fonts";
import {
  AnimatedModalContent,
  AnimatedModalShell,
} from "../../common/AnimatedModalShell";
import { FontOutlineText, FontPickerPreview } from "./FontPickerPreview";

/** A font's card, the default font's line and a heading, in CSS pixels;
 *  `GAP` between two cards, `EDGE` on either side of the grid. */
const CARD_HEIGHT = 96;
const DEFAULT_HEIGHT = 44;
const HEADER_HEIGHT = 30;
const GAP = 8;
const EDGE = 20;
/** The narrowest a card gets, and the most of them on a line. */
const CARD_MIN_WIDTH = 190;
const COLUMNS_MAX = 4;
/** How long a card is on screen before its sample is asked for: a line
 *  scrolled past is not worth the question. */
const SAMPLE_DELAY_MS = 80;
/** The size a sample is drawn at, the box it is drawn in and where its
 *  baseline lies in it, in CSS pixels. */
const SAMPLE_SIZE = 24;
const SAMPLE_HEIGHT = 34;
const SAMPLE_BASELINE = 25;

/** The label of each tab, and of each heading in the list. */
const TAB_LABELS: Record<FontTab, string> = {
  suggested: "settings.desktopLyrics.fontPicker.tabs.suggested",
  zh: "settings.desktopLyrics.fontPicker.tabs.chinese",
  ja: "settings.desktopLyrics.fontPicker.tabs.japanese",
  ko: "settings.desktopLyrics.fontPicker.tabs.korean",
  latin: "settings.desktopLyrics.fontPicker.tabs.latin",
  all: "settings.desktopLyrics.fontPicker.tabs.all",
};
const GROUP_LABELS: Record<FontGroup, string> = {
  zh: TAB_LABELS.zh,
  ja: TAB_LABELS.ja,
  ko: TAB_LABELS.ko,
  latin: TAB_LABELS.latin,
  sans: "settings.desktopLyrics.fontPicker.groups.sans",
  serif: "settings.desktopLyrics.fontPicker.groups.serif",
  script: "settings.desktopLyrics.fontPicker.groups.script",
  unknown: "settings.desktopLyrics.fontPicker.groups.other",
};

/** What an arrow key asks of the grid; the sideways ones follow the
 *  reading direction. */
function arrowMove(key: string): "next" | "previous" | "up" | "down" | null {
  switch (key) {
    case "ArrowDown":
      return "down";
    case "ArrowUp":
      return "up";
    case "ArrowRight":
      return interfaceIsRtl() ? "previous" : "next";
    case "ArrowLeft":
      return interfaceIsRtl() ? "next" : "previous";
    default:
      return null;
  }
}

/** How many cards fit side by side in a list `width` wide. */
const columnsFor = (width: number) =>
  Math.min(
    COLUMNS_MAX,
    Math.max(1, Math.floor((width - 2 * EDGE + GAP) / (CARD_MIN_WIDTH + GAP))),
  );

const lineHeight = (line: FontLine) =>
  line.kind === "header"
    ? HEADER_HEIGHT
    : (line.kind === "default" ? DEFAULT_HEIGHT : CARD_HEIGHT) + GAP;

interface FontPickerModalProps {
  /** The family in use, or empty for the default font. */
  value: string;
  /** The look of the text the font is chosen for: the preview draws its
   *  two lines in it. */
  look: DesktopLyricsStyle;
  /** Called with a family's name, or empty for the default font. The
   *  dialog stays open, so several can be tried one after the other. */
  onSelect: (family: string) => void;
  onClose: () => void;
}

/**
 * Choose among the fonts installed on this machine.
 *
 * Several hundred of them, in every writing, are not a list to read: the
 * tabs sort them by the writing they set, the plain faces with a bold
 * weight first since those are the ones lyrics read well in, and the
 * search finds any of them by any of its names, in whichever language
 * the font file gives them. Each font is a card, a few characters drawn
 * in it over its name, several to a line: a font is chosen by its look,
 * so the look is what the card shows first. Across the top, two lines of
 * lyrics in the look the window has, for the card the pointer or the
 * arrows are on.
 *
 * The search field is a combobox over the cards: the arrows move through
 * them and Enter chooses, without leaving the field.
 */
export function FontPickerModal({
  value,
  look,
  onSelect,
  onClose,
}: FontPickerModalProps) {
  const { t, i18n } = useTranslation();
  const dialogRef = useModalA11y<HTMLDivElement>(true, onClose);
  const titleId = useId();
  const listId = useId();
  const scrollRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [families, setFamilies] = useState<FontFamily[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  /** The tab chosen by hand; `null` until then, which leaves the one the
   *  font in use is under. */
  const [chosenTab, setChosenTab] = useState<FontTab | null>(null);
  /** The row the arrows or the pointer are on; `null` until they move,
   *  which leaves it on the font in use. */
  const [moved, setMoved] = useState<number | null>(null);
  /** Whether it was the arrows that moved last: the sideways ones then
   *  belong to the cards, not to the text of the search. */
  const [byArrows, setByArrows] = useState(false);
  const [columns, setColumns] = useState(COLUMNS_MAX);

  useEffect(() => {
    let open = true;
    // A fresh listing each time: the font installed a minute ago is the
    // one being looked for.
    installedFonts(true).then(
      (list) => {
        if (open) setFamilies(list);
      },
      (err) => {
        console.warn("[FontPickerModal] listing failed", err);
        if (open) setFailed(true);
      },
    );
    return () => {
      open = false;
    };
  }, []);

  // As many cards to a line as the dialog has room for.
  useLayoutEffect(() => {
    const list = scrollRef.current;
    if (!list) return;
    const measure = () => setColumns(columnsFor(list.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, []);

  const current = useMemo(
    () =>
      families && value !== "" ? findFontFamily(families, value) : undefined,
    [families, value],
  );
  // The interface's language, then the system's: what the reader reads.
  const languages = useMemo(
    () => [i18n.language, ...navigator.languages],
    [i18n.language],
  );
  const form = useMemo(() => chineseForm(languages), [languages]);
  const tabs = useMemo(() => (families ? fontTabs(families) : []), [families]);
  const counts = useMemo(
    () => (families ? fontTabCounts(families) : null),
    [families],
  );
  // The tab the font in use was under when the dialog opened: choosing
  // another font does not move the list to another tab.
  const [openedOn, setOpenedOn] = useState<FontTab | null>(null);
  if (families && openedOn === null) setOpenedOn(tabOfFont(current));
  const wantedTab = chosenTab ?? openedOn ?? "suggested";
  const tab = tabs.includes(wantedTab) ? wantedTab : "all";
  const searching = query.trim() !== "";

  const rows = useMemo<FontRow[]>(() => {
    if (!families) return [];
    if (searching) return searchFonts(families, query);
    return fontRows(families, tab, preferredFontScript(current, languages));
    // Not `current`: the font just chosen does not reorder the list
    // under the pointer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [families, searching, query, tab, languages]);
  const lines = useMemo(() => fontGrid(rows, columns), [rows, columns]);

  const selectedRow = useMemo(
    () =>
      rows.findIndex((row) =>
        value === ""
          ? row.kind === "default"
          : row.kind === "font" &&
            row.family.name.toLowerCase() === value.toLowerCase(),
      ),
    [rows, value],
  );
  const firstRow = rows.findIndex((row) => row.kind !== "header");
  const activeRow =
    moved !== null && moved < rows.length && rows[moved].kind !== "header"
      ? moved
      : selectedRow >= 0
        ? selectedRow
        : firstRow;
  // What the preview draws: the font pointed at once something was, or
  // the first one found by a search; the font in use until then,
  // whichever tab it is under.
  const active = activeRow >= 0 ? rows[activeRow] : undefined;
  const previewed =
    (moved !== null || searching) && active
      ? active.kind === "font"
        ? active.family
        : null
      : (current ?? null);

  const getItemKey = useCallback(
    (index: number) => {
      const line = lines[index];
      if (line.kind === "header") return `header:${line.group}`;
      if (line.kind === "default") return "default";
      const first = rows[line.first];
      return `cards:${first.kind === "font" ? first.family.name : ""}`;
    },
    [lines, rows],
  );
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => lineHeight(lines[index]),
    // The lines of another tab are other lines, of other heights.
    getItemKey,
    paddingStart: 4,
    paddingEnd: 12,
    overscan: 2,
  });

  // Open on the font in use, not on the top of the list.
  const listed = families !== null;
  useEffect(() => {
    if (listed && selectedRow > 0) {
      virtualizer.scrollToIndex(fontLineOfRow(lines, selectedRow), {
        align: "center",
      });
    }
    // Once, when the listing arrives: afterwards the list is the user's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listed]);

  const choose = (row: FontRow) => {
    if (row.kind !== "header") {
      onSelect(row.kind === "font" ? row.family.name : "");
    }
  };

  const showTab = (next: FontTab) => {
    setChosenTab(next);
    setQuery("");
    setMoved(null);
    setByArrows(false);
    scrollRef.current?.scrollTo({ top: 0 });
    // Back to the field, where the arrows move through the cards.
    searchRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (activeRow < 0) return;
    if (e.key === "Enter") {
      e.preventDefault();
      choose(rows[activeRow]);
      return;
    }
    const move = arrowMove(e.key);
    if (move === null) return;
    // Left and right are the field's own while a search is being
    // written, and the cards' once the arrows are among them.
    const sideways = move === "next" || move === "previous";
    if (sideways && query !== "" && !byArrows) return;
    e.preventDefault();
    // Even an arrow with nowhere to go hands the arrows to the cards: a
    // search that leaves one line of them has no line above or below,
    // and its second card would be out of the keyboard's reach.
    setByArrows(true);
    const next = fontGridStep(rows, lines, activeRow, move);
    if (next === null) return;
    setMoved(next);
    virtualizer.scrollToIndex(fontLineOfRow(lines, next));
  };

  const rowId = (index: number) => `${listId}-${index}`;
  const item = (index: number, style?: CSSProperties) => {
    const row = rows[index];
    return (
      <FontItem
        key={index}
        id={rowId(index)}
        family={row.kind === "font" ? row.family : null}
        language={i18n.language}
        form={form}
        selected={index === selectedRow}
        active={index === activeRow}
        onPoint={() => {
          if (moved !== index) setMoved(index);
          if (byArrows) setByArrows(false);
        }}
        onChoose={() => {
          setMoved(index);
          choose(row);
        }}
        style={style}
      />
    );
  };

  return (
    <AnimatedModalShell isOpen onBackdropClick={onClose}>
      <AnimatedModalContent
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex h-[80vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white text-zinc-900 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
      >
        <div className="flex items-center gap-3 px-5 py-3">
          {/* First in the document, second on screen: the dialog hook puts
              the focus on the first control it finds, and that has to be
              the field, so that typing searches at once. */}
          <div className="relative order-2 w-64 max-w-[55%]">
            <Search
              size={15}
              aria-hidden="true"
              className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-zinc-400"
            />
            <input
              ref={searchRef}
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={
                activeRow >= 0 ? rowId(activeRow) : undefined
              }
              aria-label={t("settings.desktopLyrics.fontPicker.search")}
              placeholder={t("settings.desktopLyrics.fontPicker.search")}
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setMoved(null);
                setByArrows(false);
                scrollRef.current?.scrollTo({ top: 0 });
              }}
              onKeyDown={onKeyDown}
              className="w-full rounded-lg border border-zinc-200 bg-white py-1.5 pe-3 ps-9 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </div>
          <h2
            id={titleId}
            className="order-1 min-w-0 flex-1 truncate text-base font-semibold"
          >
            {t("settings.desktopLyrics.fontPicker.title")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="order-3 rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:hover:bg-zinc-800"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <FontPickerPreview
          family={previewed}
          look={look}
          form={form}
          inUse={previewed === (current ?? null)}
          className="border-y border-zinc-200 dark:border-zinc-800"
        />

        {tabs.length > 0 && (
          <div
            role="group"
            aria-label={t("settings.desktopLyrics.fontPicker.tabsLabel")}
            className="flex flex-wrap gap-1.5 px-5 pb-2 pt-3"
          >
            {tabs.map((name) => {
              // A search looks through every tab, so none is the one
              // shown while it lasts.
              const shown = !searching && name === tab;
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={shown}
                  // What the suggestions are, where a paragraph used to
                  // say it above every list.
                  title={
                    name === "suggested"
                      ? t("settings.desktopLyrics.fontPicker.suggestedHint")
                      : undefined
                  }
                  onClick={() => showTab(name)}
                  className={`rounded-full px-3 py-1 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                    shown
                      ? "bg-emerald-500 text-white"
                      : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
                  }`}
                >
                  {t(TAB_LABELS[name])}
                  {/* The space is what a screen reader hears between
                      the name and the number. */}
                  {counts && " "}
                  {counts && (
                    <span
                      className={`ms-0.5 text-xs tabular-nums ${
                        shown ? "text-white/80" : "text-zinc-500"
                      }`}
                    >
                      {counts[name]}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
          {rows.length === 0 ? (
            <p
              role={failed ? "alert" : "status"}
              className="settings-description px-5 py-8 text-center text-sm"
            >
              {failed
                ? t("settings.desktopLyrics.fontPicker.failed")
                : families === null
                  ? t("common.loading")
                  : t("settings.desktopLyrics.fontPicker.empty")}
            </p>
          ) : (
            <div
              id={listId}
              role="listbox"
              aria-labelledby={titleId}
              className="relative w-full"
              style={{ height: virtualizer.getTotalSize() }}
            >
              {virtualizer.getVirtualItems().map((placed) => {
                const line = lines[placed.index];
                const style = {
                  height: placed.size,
                  transform: `translateY(${placed.start}px)`,
                  paddingInline: EDGE,
                };
                if (line.kind === "header") {
                  return (
                    <div
                      key={placed.key}
                      role="presentation"
                      style={style}
                      className="absolute inset-x-0 top-0 flex items-center text-xs font-medium text-zinc-500"
                    >
                      {t(GROUP_LABELS[line.group])}
                    </div>
                  );
                }
                if (line.kind === "default") {
                  return (
                    <div
                      key={placed.key}
                      role="presentation"
                      style={style}
                      className="absolute inset-x-0 top-0"
                    >
                      {item(line.row, { height: DEFAULT_HEIGHT })}
                    </div>
                  );
                }
                return (
                  <div
                    key={placed.key}
                    role="presentation"
                    style={{
                      ...style,
                      gap: GAP,
                      gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                    }}
                    className="absolute inset-x-0 top-0 grid content-start"
                  >
                    {Array.from({ length: line.count }, (_, at) =>
                      item(line.first + at, { height: CARD_HEIGHT }),
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </AnimatedModalContent>
    </AnimatedModalShell>
  );
}

/**
 * One choice: a font's card, or the default font's line when `family` is
 * `null`.
 */
function FontItem({
  id,
  family,
  language,
  form,
  selected,
  active,
  onPoint,
  onChoose,
  style,
}: {
  id: string;
  /** `null` for the default font. */
  family: FontFamily | null;
  language: string;
  form: "zh-Hant" | "zh-Hans" | null;
  selected: boolean;
  active: boolean;
  /** The pointer moved over it. */
  onPoint: () => void;
  onChoose: () => void;
  style?: CSSProperties;
}) {
  const { t } = useTranslation();
  const names = family
    ? fontDisplayNames(family, language)
    : {
        main: t("settings.desktopLyrics.fontDefault"),
        other: t("settings.desktopLyrics.fontPicker.defaultHint"),
      };
  // The name is written in the interface font, where it can always be
  // read: a font of ornaments writes its own name in ornaments. What is
  // drawn in the font is a sample above it.
  const sample = useFontTextOutline(
    family ? pickFontFace(family, 400) : undefined,
    family ? fontSample(family, form) : null,
    0,
    SAMPLE_DELAY_MS,
  );
  const check = (
    <Check
      size={16}
      aria-hidden="true"
      className={`shrink-0 text-emerald-500 ${selected ? "" : "invisible"}`}
    />
  );

  return (
    <div
      id={id}
      role="option"
      aria-selected={selected}
      onClick={onChoose}
      // Moved, not entered: a list scrolled by the arrows slides under a
      // pointer at rest, which points at nothing.
      onMouseMove={onPoint}
      style={style}
      className={`relative flex min-w-0 cursor-pointer select-none rounded-xl border px-3 transition-colors ${
        family ? "flex-col justify-center gap-1" : "items-center gap-2"
      } ${
        selected
          ? "border-emerald-500 ring-1 ring-inset ring-emerald-500"
          : active
            ? "border-zinc-300 dark:border-zinc-600"
            : "border-zinc-200 dark:border-zinc-800"
      } ${
        active
          ? "bg-zinc-100 dark:bg-zinc-800"
          : "bg-zinc-50 hover:bg-zinc-100 dark:bg-zinc-800/40 dark:hover:bg-zinc-800"
      }`}
    >
      {family ? (
        <>
          {/* No line kept for a sample that will not come: a font of
              symbols, or one that lacks these characters, shows its
              name alone, in the middle of the card. */}
          {sample !== null && (
            <span
              style={{ height: SAMPLE_HEIGHT }}
              className="flex items-center overflow-hidden pe-6 text-zinc-900 dark:text-zinc-100"
            >
              {sample && (
                <FontOutlineText
                  outline={sample}
                  size={SAMPLE_SIZE}
                  height={SAMPLE_HEIGHT}
                  baseline={SAMPLE_BASELINE}
                />
              )}
            </span>
          )}
          <span className="min-w-0">
            <span dir="auto" className="block truncate text-sm">
              {names.main}
            </span>
            {(names.other || sample !== null) && (
              <span
                dir="auto"
                className="block h-4 truncate text-xs text-zinc-500"
              >
                {names.other}
              </span>
            )}
          </span>
          <span className="absolute end-3 top-3">{check}</span>
        </>
      ) : (
        <>
          <span dir="auto" className="truncate text-sm">
            {names.main}
          </span>
          <span
            dir="auto"
            className="min-w-0 flex-1 truncate text-xs text-zinc-500"
          >
            {names.other}
          </span>
          {check}
        </>
      )}
    </div>
  );
}
