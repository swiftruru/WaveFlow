import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  lyricsTextAttributes,
  type LyricsSurface,
  type LyricsTextStyle,
} from "../../../lib/lyricsTextStyle";

/**
 * What each view's lines are made of in the classic layout: the same
 * classes the view itself puts on a line
 * (`ImmersiveLyricsColumn`, `lyricsLineClass`, `MiniLyricsStage`), so the
 * preview starts from the look the view has before anything is set. The
 * frame has the view's proportions and its ground: a wide dark stage, a
 * narrow column on the panel's surface, the mini-player's small window.
 * The three stand in a stage of one height, so the card under them does
 * not move from one tab to the next.
 */
const SURFACES: Record<
  LyricsSurface,
  {
    frame: string;
    list: string;
    /** A line, by how it stands to the one being sung. */
    line: Record<"past" | "active" | "next", string>;
    /** Opacity of the words of the sung line: sung, then not yet. The
     *  panel tells them apart by tone instead. */
    words: [number, number] | null;
  }
> = {
  immersive: {
    frame: "w-full bg-zinc-950 px-8",
    list: "mx-auto max-w-3xl space-y-6",
    line: {
      past: "text-3xl md:text-4xl font-bold leading-snug text-white/40",
      active: "text-3xl md:text-4xl font-bold leading-snug text-white",
      next: "text-3xl md:text-4xl font-bold leading-snug text-white/70",
    },
    words: [0.8, 0.45],
  },
  panel: {
    frame:
      "w-full max-w-[22rem] border-x border-zinc-200 bg-white px-6 dark:border-zinc-800 dark:bg-zinc-900",
    list: "space-y-3",
    line: {
      past: "text-base leading-relaxed text-zinc-300 dark:text-zinc-600",
      active:
        "text-base leading-relaxed font-semibold text-zinc-900 dark:text-white",
      next: "text-base leading-relaxed text-zinc-500 dark:text-zinc-400",
    },
    words: null,
  },
  mini: {
    frame: "my-4 w-[17.5rem] max-w-full rounded-xl bg-zinc-900 px-3",
    list: "space-y-2",
    line: {
      past: "text-[11px] leading-snug text-white/30",
      active: "text-[15px] leading-snug font-semibold text-white",
      next: "text-[11px] leading-snug text-white/55",
    },
    words: [0.8, 0.45],
  },
};

/**
 * A view's lyrics as its text style draws them: the line before, the one
 * being sung with part of it sung, and a long line after it that wraps.
 *
 * It carries the same attributes as the view and is drawn by the same
 * stylesheet (`lyrics-text-style.css`), so what a control changes here is
 * what it changes there. What is left unset shows the classic layout's
 * look; a fluid skin draws its own over the view itself.
 */
export function LyricsTextPreview({
  surface,
  style,
  fontFamily,
}: {
  surface: LyricsSurface;
  style: LyricsTextStyle;
  /** The CSS family of the chosen font, once loaded. */
  fontFamily: string | undefined;
}) {
  const { t } = useTranslation();
  const look = SURFACES[surface];
  const attributes = lyricsTextAttributes(surface, style, fontFamily);
  const align = surface === "panel" ? "text-start" : "text-center";
  const [sungOpacity, unsungOpacity] = look.words ?? [undefined, undefined];

  // The sung line stays in the middle of the frame whatever the size, as
  // it does in the view: the list is hung from the frame's middle and
  // moved up by where its sung line's own middle lies. Measured, since a
  // size, a line height or a font that has just loaded all move it.
  const listRef = useRef<HTMLUListElement>(null);
  const activeRef = useRef<HTMLLIElement>(null);
  const [lift, setLift] = useState(0);
  useLayoutEffect(() => {
    const list = listRef.current;
    const active = activeRef.current;
    if (!list || !active) return;
    const measure = () => setLift(active.offsetTop + active.offsetHeight / 2);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
    // Measured again for another view: the same list, other lines.
  }, [surface]);

  return (
    <div
      aria-hidden="true"
      className="flex h-72 items-stretch justify-center overflow-hidden"
    >
      <div className={`relative overflow-hidden ${look.frame}`} {...attributes}>
        <ul
          ref={listRef}
          data-lyrics-lines
          className={`absolute inset-x-0 top-1/2 px-[inherit] ${look.list}`}
          style={{ transform: `translateY(${-lift}px)` }}
        >
          <li>
            <p
              dir="auto"
              data-lyrics-line="past"
              className={`${align} ${look.line.past}`}
            >
              {t("settings.desktopLyrics.previewNext")}
            </p>
          </li>
          <li ref={activeRef}>
            <p
              dir="auto"
              data-lyrics-line="active"
              className={`${align} ${look.line.active}`}
            >
              <span data-lyrics-word="sung" style={{ opacity: sungOpacity }}>
                {t("settings.desktopLyrics.previewSung")}
              </span>{" "}
              <span
                data-lyrics-word="unsung"
                className={look.words ? undefined : "opacity-60"}
                style={{ opacity: unsungOpacity }}
              >
                {t("settings.desktopLyrics.previewUnsung")}
              </span>
            </p>
          </li>
          <li>
            <p
              dir="auto"
              data-lyrics-line="next"
              className={`${align} ${look.line.next}`}
            >
              {t("settings.lyricsText.previewLong")}
            </p>
          </li>
        </ul>
      </div>
    </div>
  );
}
