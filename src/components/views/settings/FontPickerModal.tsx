import {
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

import { useModalA11y } from "../../../hooks/useModalA11y";
import {
  findFontFamily,
  fontTextOutline,
  installedFonts,
  knownFontTextOutline,
  pickFontFace,
} from "../../../lib/installedFonts";
import type { FontFamily, FontTextOutline } from "../../../lib/tauri/fonts";
import {
  AnimatedModalContent,
  AnimatedModalShell,
} from "../../common/AnimatedModalShell";

const ROW_HEIGHT = 48;
/** How long a row is on screen before its name is asked for: a row
 *  scrolled past is not worth the question. */
const PREVIEW_DELAY_MS = 80;
/** The size a name is drawn at, the box it is drawn in and where its
 *  baseline lies in it, in CSS pixels. */
const PREVIEW_SIZE = 17;
const PREVIEW_HEIGHT = 28;
const PREVIEW_BASELINE = 20;

/**
 * `text` as `family`'s regular face draws it, once the row has been on
 * screen a moment, or `null` while that is not known or when the face
 * cannot draw it: the row then writes the name in the interface font.
 *
 * The outline, not the font. A face loaded into the page stays in its
 * memory until the window closes, and this list names several hundred.
 */
function usePreviewOutline(
  family: FontFamily | null,
  text: string,
): FontTextOutline | null {
  const face = family ? pickFontFace(family, 400) : undefined;
  const [asked, setAsked] = useState<{
    face: string;
    text: string;
    outline: FontTextOutline;
  } | null>(null);

  useEffect(() => {
    if (!face || knownFontTextOutline(face, text) !== undefined) return;
    let shown = true;
    const timer = window.setTimeout(() => {
      fontTextOutline(face, text).then(
        (outline) => {
          if (shown && outline) setAsked({ face: face.id, text, outline });
        },
        (err: unknown) => {
          // The row keeps the interface font: the name is still readable.
          console.warn("[FontPickerModal] preview failed", err);
        },
      );
    }, PREVIEW_DELAY_MS);
    return () => {
      shown = false;
      window.clearTimeout(timer);
    };
  }, [face, text]);

  if (!face) return null;
  const known = knownFontTextOutline(face, text);
  if (known !== undefined) return known;
  return asked && asked.face === face.id && asked.text === text
    ? asked.outline
    : null;
}

/** A name drawn from its outline, set like a line of text of
 *  `PREVIEW_SIZE`: the same baseline whatever the font's own height. */
function OutlinedName({ outline }: { outline: FontTextOutline }) {
  const unit = outline.unitsPerEm / PREVIEW_SIZE;
  return (
    <svg
      aria-hidden="true"
      width={Math.ceil(outline.advance / unit)}
      height={PREVIEW_HEIGHT}
      viewBox={`0 ${-PREVIEW_BASELINE * unit} ${outline.advance} ${PREVIEW_HEIGHT * unit}`}
      preserveAspectRatio="xMinYMid meet"
      fill="currentColor"
      className="shrink-0 overflow-visible"
    >
      <path d={outline.path} />
    </svg>
  );
}

/** `text` folded for comparing: case, width and spaces set aside, so
 *  "notosans" finds "Noto Sans" and full-width letters find half-width. */
function fold(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
}

/**
 * The name to show `family` by to someone reading `language`, and the
 * other one to put beside it: a font is looked for by the name its
 * reader knows, and recognised by the other.
 */
function displayNames(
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

interface FontPickerModalProps {
  /** The family in use, or empty for the default font. */
  value: string;
  /** Called with a family's name, or empty for the default font. The
   *  dialog stays open, so several can be tried one after the other. */
  onSelect: (family: string) => void;
  onClose: () => void;
}

/**
 * Choose among the fonts installed on this machine. Each is found by any
 * of its names, in whichever language the font file gives them, and its
 * row is written in the font itself.
 *
 * The search field is a combobox over the list: the arrows move through
 * it and Enter chooses, without leaving the field.
 */
export function FontPickerModal({
  value,
  onSelect,
  onClose,
}: FontPickerModalProps) {
  const { t, i18n } = useTranslation();
  const dialogRef = useModalA11y<HTMLDivElement>(true, onClose);
  const titleId = useId();
  const listId = useId();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [families, setFamilies] = useState<FontFamily[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  /** The row the arrows are on; `null` until they move, which leaves it
   *  on the font in use. */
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

  // `null` is the default font's row, offered while nothing is searched.
  const rows = useMemo<Array<FontFamily | null>>(() => {
    if (!families) return [];
    const wanted = fold(query);
    if (wanted === "") return [null, ...families];
    return families.filter(
      (family) =>
        fold(family.name).includes(wanted) ||
        family.localized.some((name) => fold(name.name).includes(wanted)),
    );
  }, [families, query]);

  const selectedRow = useMemo(() => {
    if (value === "") return rows.indexOf(null);
    const found = findFontFamily(
      rows.filter((row) => row !== null),
      value,
    );
    return found ? rows.indexOf(found) : -1;
  }, [rows, value]);
  const activeRow = Math.min(
    rows.length - 1,
    moved ?? Math.max(0, selectedRow),
  );

  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 4,
  });

  // Open on the font in use, not on the top of four hundred others.
  const listed = families !== null;
  useEffect(() => {
    if (listed && selectedRow > 0) {
      virtualizer.scrollToIndex(selectedRow, { align: "center" });
    }
    // Once, when the listing arrives: afterwards the list is the user's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listed]);

  const choose = (row: FontFamily | null) => onSelect(row ? row.name : "");

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (rows.length === 0) return;
    let next: number;
    if (e.key === "ArrowDown") next = Math.min(rows.length - 1, activeRow + 1);
    else if (e.key === "ArrowUp") next = Math.max(0, activeRow - 1);
    else if (e.key === "Enter") {
      e.preventDefault();
      choose(rows[activeRow]);
      return;
    } else return;
    e.preventDefault();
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
        className="flex h-[75vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white text-zinc-900 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
      >
        {/* First in the document, second on screen: the dialog hook puts the
            focus on the first control it finds, and that has to be the
            field, so that typing searches at once. */}
        <div className="order-2 px-5 py-3">
          <div className="relative">
            <Search
              size={15}
              aria-hidden="true"
              className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-zinc-400"
            />
            <input
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={
                rows.length > 0 ? rowId(activeRow) : undefined
              }
              aria-label={t("settings.desktopLyrics.fontPicker.search")}
              placeholder={t("settings.desktopLyrics.fontPicker.search")}
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setMoved(0);
                scrollRef.current?.scrollTo({ top: 0 });
              }}
              onKeyDown={onKeyDown}
              className="w-full rounded-lg border border-zinc-200 bg-white py-2 pe-3 ps-9 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </div>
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

        <div
          ref={scrollRef}
          className="order-3 min-h-0 flex-1 overflow-y-auto border-t border-zinc-200 dark:border-zinc-800"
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
                return (
                  <FontRow
                    key={row ? row.name : ""}
                    id={rowId(item.index)}
                    family={row}
                    language={i18n.language}
                    selected={item.index === selectedRow}
                    active={item.index === activeRow}
                    onChoose={() => {
                      setMoved(item.index);
                      choose(row);
                    }}
                    style={{
                      height: item.size,
                      transform: `translateY(${item.start}px)`,
                    }}
                  />
                );
              })}
            </div>
          )}
        </div>
      </AnimatedModalContent>
    </AnimatedModalShell>
  );
}

function FontRow({
  id,
  family,
  language,
  selected,
  active,
  onChoose,
  style,
}: {
  id: string;
  /** `null` for the default font's row. */
  family: FontFamily | null;
  language: string;
  selected: boolean;
  active: boolean;
  onChoose: () => void;
  style: CSSProperties;
}) {
  const { t } = useTranslation();
  const names = family
    ? displayNames(family, language)
    : {
        main: t("settings.desktopLyrics.fontDefault"),
        other: t("settings.desktopLyrics.fontPicker.defaultHint"),
      };
  const outline = usePreviewOutline(family, names.main);

  return (
    <div
      id={id}
      role="option"
      aria-selected={selected}
      onClick={onChoose}
      // An ornament font writes its name in ornaments: the name in plain
      // letters is a pointer's rest away.
      title={outline ? names.main : undefined}
      style={style}
      className={`absolute inset-x-0 top-0 flex cursor-pointer items-center gap-3 px-5 ${
        active
          ? "bg-zinc-100 dark:bg-zinc-800"
          : "hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
      }`}
    >
      <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
        {outline && <OutlinedName outline={outline} />}
        {/* Still the row's name to a screen reader when it is drawn. */}
        <span dir="auto" className={outline ? "sr-only" : "truncate text-base"}>
          {names.main}
        </span>
        {names.other && (
          <span dir="auto" className="shrink-0 text-xs text-zinc-500">
            {names.other}
          </span>
        )}
      </span>
      {selected && (
        <Check
          size={16}
          aria-hidden="true"
          className="shrink-0 text-emerald-500"
        />
      )}
    </div>
  );
}
