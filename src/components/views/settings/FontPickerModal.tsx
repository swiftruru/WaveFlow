import {
  useCallback,
  useEffect,
  useId,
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
import {
  chineseForm,
  fontDisplayNames,
  fontRows,
  fontSample,
  fontTabs,
  preferredFontScript,
  searchFonts,
  tabOfFont,
  type FontGroup,
  type FontRow,
  type FontTab,
} from "../../../lib/fontPicker";
import {
  findFontFamily,
  installedFonts,
  pickFontFace,
} from "../../../lib/installedFonts";
import type { FontFamily, FontTextOutline } from "../../../lib/tauri/fonts";
import {
  AnimatedModalContent,
  AnimatedModalShell,
} from "../../common/AnimatedModalShell";
import { FontPickerPreview } from "./FontPickerPreview";

const ROW_HEIGHT = 48;
const HEADER_HEIGHT = 34;
/** How long a row is on screen before its sample is asked for: a row
 *  scrolled past is not worth the question. */
const SAMPLE_DELAY_MS = 80;
/** The size a sample is drawn at, the box it is drawn in and where its
 *  baseline lies in it, in CSS pixels. */
const SAMPLE_SIZE = 18;
const SAMPLE_HEIGHT = 28;
const SAMPLE_BASELINE = 20;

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

/** A sample drawn from its outline, set like a line of text of
 *  `SAMPLE_SIZE`: the same baseline whatever the font's own height. */
function OutlinedSample({ outline }: { outline: FontTextOutline }) {
  const unit = outline.unitsPerEm / SAMPLE_SIZE;
  return (
    <svg
      aria-hidden="true"
      width={Math.ceil(outline.advance / unit)}
      height={SAMPLE_HEIGHT}
      viewBox={`0 ${-SAMPLE_BASELINE * unit} ${outline.advance} ${SAMPLE_HEIGHT * unit}`}
      preserveAspectRatio="xMaxYMid meet"
      fill="currentColor"
      className="shrink-0 overflow-visible"
    >
      <path d={outline.path} />
    </svg>
  );
}

const rowKey = (row: FontRow) =>
  row.kind === "font"
    ? `font:${row.family.name}`
    : row.kind === "header"
      ? `header:${row.group}`
      : "default";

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
 * the font file gives them. Each row shows a few characters drawn in the
 * font, and the pane beside the list two lines of lyrics in the look the
 * window has, for the row the pointer or the arrows are on.
 *
 * The search field is a combobox over the list: the arrows move through
 * it and Enter chooses, without leaving the field.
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
  // What the preview draws: the row pointed at once something was, or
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
    (index: number) => rowKey(rows[index]),
    [rows],
  );
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) =>
      rows[index].kind === "header" ? HEADER_HEIGHT : ROW_HEIGHT,
    // The rows of another tab are other rows, of other heights.
    getItemKey,
    overscan: 4,
  });

  // Open on the font in use, not on the top of the list.
  const listed = families !== null;
  useEffect(() => {
    if (listed && selectedRow > 0) {
      virtualizer.scrollToIndex(selectedRow, { align: "center" });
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
    scrollRef.current?.scrollTo({ top: 0 });
    // Back to the field, where the arrows move through the list.
    searchRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (activeRow < 0) return;
    if (e.key === "Enter") {
      e.preventDefault();
      choose(rows[activeRow]);
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    // The next row that is a font, past any heading.
    const step = e.key === "ArrowDown" ? 1 : -1;
    let next = activeRow + step;
    while (next >= 0 && next < rows.length && rows[next].kind === "header") {
      next += step;
    }
    if (next < 0 || next >= rows.length) return;
    setMoved(next);
    virtualizer.scrollToIndex(next);
  };

  const rowId = (index: number) => `${listId}-${index}`;

  return (
    <AnimatedModalShell isOpen onBackdropClick={onClose}>
      <AnimatedModalContent
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex h-[80vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white text-zinc-900 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
      >
        {/* First in the document, second on screen: the dialog hook puts the
            focus on the first control it finds, and that has to be the
            field, so that typing searches at once. */}
        <div className="order-2 space-y-2.5 px-5 py-3">
          <div className="relative">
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
                scrollRef.current?.scrollTo({ top: 0 });
              }}
              onKeyDown={onKeyDown}
              className="w-full rounded-lg border border-zinc-200 bg-white py-2 pe-3 ps-9 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </div>
          {tabs.length > 0 && (
            <div
              role="group"
              aria-label={t("settings.desktopLyrics.fontPicker.tabsLabel")}
              className="flex flex-wrap gap-1.5"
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
                    onClick={() => showTab(name)}
                    className={`rounded-full px-3 py-1 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                      shown
                        ? "bg-emerald-500 text-white"
                        : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
                    }`}
                  >
                    {t(TAB_LABELS[name])}
                  </button>
                );
              })}
            </div>
          )}
          {!searching && tab === "suggested" && tabs.length > 0 && (
            <p className="settings-description text-xs">
              {t("settings.desktopLyrics.fontPicker.suggestedHint")}
            </p>
          )}
        </div>

        <div className="order-1 flex items-center justify-between gap-3 px-5 pt-4">
          <h2 id={titleId} className="text-base font-semibold">
            {t("settings.desktopLyrics.fontPicker.title")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:hover:bg-zinc-800"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {/* The list and, beside it, the preview; above it in a window too
            narrow for the two. */}
        <div className="order-3 flex min-h-0 flex-1 flex-col border-t border-zinc-200 md:flex-row dark:border-zinc-800">
          <div
            ref={scrollRef}
            className="order-2 min-h-0 flex-1 overflow-y-auto md:order-1"
          >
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
                {virtualizer.getVirtualItems().map((item) => {
                  const row = rows[item.index];
                  const style = {
                    height: item.size,
                    transform: `translateY(${item.start}px)`,
                  };
                  if (row.kind === "header") {
                    return (
                      <div
                        key={item.key}
                        role="presentation"
                        style={style}
                        className="absolute inset-x-0 top-0 flex items-end px-5 pb-1.5 text-xs font-medium text-zinc-500"
                      >
                        {t(GROUP_LABELS[row.group])}
                      </div>
                    );
                  }
                  return (
                    <FontRowItem
                      key={item.key}
                      id={rowId(item.index)}
                      family={row.kind === "font" ? row.family : null}
                      language={i18n.language}
                      form={form}
                      selected={item.index === selectedRow}
                      active={item.index === activeRow}
                      onPoint={() => {
                        if (moved !== item.index) setMoved(item.index);
                      }}
                      onChoose={() => {
                        setMoved(item.index);
                        choose(row);
                      }}
                      style={style}
                    />
                  );
                })}
              </div>
            )}
          </div>
          <FontPickerPreview
            family={previewed}
            look={look}
            form={form}
            className="order-1 shrink-0 border-b border-zinc-200 md:order-2 md:w-[46%] md:border-b-0 md:border-s dark:border-zinc-800"
          />
        </div>
      </AnimatedModalContent>
    </AnimatedModalShell>
  );
}

function FontRowItem({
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
  /** `null` for the default font's row. */
  family: FontFamily | null;
  language: string;
  form: "zh-Hant" | "zh-Hans" | null;
  selected: boolean;
  active: boolean;
  /** The pointer moved over the row. */
  onPoint: () => void;
  onChoose: () => void;
  style: CSSProperties;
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
  // drawn in the font is a sample beside it.
  const sample = useFontTextOutline(
    family ? pickFontFace(family, 400) : undefined,
    family ? fontSample(family, form) : null,
    0,
    SAMPLE_DELAY_MS,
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
      className={`absolute inset-x-0 top-0 flex cursor-pointer select-none items-center gap-3 px-5 ${
        active
          ? "bg-zinc-100 dark:bg-zinc-800"
          : "hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
      }`}
    >
      <span className="min-w-0 flex-1">
        <span dir="auto" className="block truncate text-sm">
          {names.main}
        </span>
        {names.other && (
          <span dir="auto" className="block truncate text-xs text-zinc-500">
            {names.other}
          </span>
        )}
      </span>
      {sample && (
        <span className="flex max-w-[45%] shrink-0 justify-end overflow-hidden text-zinc-600 dark:text-zinc-300">
          <OutlinedSample outline={sample} />
        </span>
      )}
      <Check
        size={16}
        aria-hidden="true"
        className={`shrink-0 text-emerald-500 ${selected ? "" : "invisible"}`}
      />
    </div>
  );
}
