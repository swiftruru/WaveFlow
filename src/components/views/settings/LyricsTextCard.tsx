import { useId, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Type } from "lucide-react";

import { useLyricsTextStyle } from "../../../hooks/useLyricsTextStyle";
import { forwardArrowKey } from "../../../lib/direction";
import {
  LYRICS_SURFACES,
  type LyricsSurface,
} from "../../../lib/lyricsTextStyle";
import { DesktopLyricsCard } from "./DesktopLyricsCard";
import { LyricsTextStyleEditor } from "./LyricsTextStyleEditor";

/** The four places lyrics are shown, one tab each. The desktop lyrics
 *  window comes last: it is a window of its own, with more to set than
 *  its text. */
type LyricsTextTab = LyricsSurface | "desktop";

const TABS: readonly LyricsTextTab[] = [...LYRICS_SURFACES, "desktop"];

const TAB_LABELS: Record<LyricsTextTab, string> = {
  immersive: "settings.lyricsText.tabs.immersive",
  panel: "settings.lyricsText.tabs.panel",
  mini: "settings.lyricsText.tabs.mini",
  desktop: "desktopLyrics.title",
};

/**
 * Settings → Lyrics → Lyrics text: how the lyrics are written in each
 * of the four places they are shown. A tab per place, since each keeps a
 * style of its own: the words of a full-screen view and of the
 * mini-player's 280 px are not set the same way.
 *
 * The first three tabs edit a view's text style
 * ([`LyricsTextStyleEditor`](./LyricsTextStyleEditor.tsx)); the fourth is
 * the desktop lyrics card as it was, which also opens and locks its
 * window.
 */
export function LyricsTextCard() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<LyricsTextTab>("immersive");
  // The view the editor shows: the tab, or the last one that was a view
  // while the desktop lyrics tab is in front.
  const [surface, setSurface] = useState<LyricsSurface>("immersive");
  const showTab = (name: LyricsTextTab) => {
    setTab(name);
    if (name !== "desktop") setSurface(name);
  };
  // The three views' styles, read here so that one editor serves them
  // all (see `LyricsTextStyleEditor`).
  const styles = {
    immersive: useLyricsTextStyle("immersive"),
    panel: useLyricsTextStyle("panel"),
    mini: useLyricsTextStyle("mini"),
  };
  const baseId = useId();
  const tabId = (name: LyricsTextTab) => `${baseId}-tab-${name}`;
  const panelId = `${baseId}-panel`;

  // Roving tabs: arrows move, Home / End jump, the focused tab opens.
  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next: number | null = null;
    if (e.key === forwardArrowKey(e.currentTarget))
      next = (index + 1) % TABS.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight")
      next = (index - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = TABS.length - 1;
    if (next == null) return;
    e.preventDefault();
    showTab(TABS[next]);
    const tabs =
      e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
        '[role="tab"]',
      );
    tabs?.[next]?.focus();
  };

  return (
    <div>
      <div className="px-4 pt-3 space-y-3">
        <div className="flex items-start gap-4">
          <Type size={16} className="settings-row-icon" aria-hidden="true" />
          <p className="text-xs settings-description">
            {t("settings.lyricsText.subtitle")}
          </p>
        </div>
        <div
          role="tablist"
          aria-label={t("settings.lyricsText.tabsLabel")}
          className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-zinc-200 bg-zinc-100 p-1 dark:border-zinc-700 dark:bg-zinc-800/60"
        >
          {TABS.map((name, i) => {
            const active = name === tab;
            return (
              <button
                key={name}
                type="button"
                role="tab"
                id={tabId(name)}
                aria-controls={panelId}
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onClick={() => showTab(name)}
                onKeyDown={(e) => onTabKey(e, i)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                  active
                    ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-900 dark:text-white"
                    : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                }`}
              >
                {t(TAB_LABELS[name])}
              </button>
            );
          })}
        </div>
      </div>
      {/* Both stay mounted and the tab hides one: a panel taken out and
          another put in leaves the page shorter for a moment, and a page
          scrolled near its end then jumps. The desktop lyrics card was
          always on this page, so nothing more is loaded than before. */}
      <div role="tabpanel" id={panelId} aria-labelledby={tabId(tab)}>
        <div hidden={tab !== "desktop"}>
          <DesktopLyricsCard />
        </div>
        <div hidden={tab === "desktop"} className="px-4 py-3">
          <LyricsTextStyleEditor surface={surface} {...styles[surface]} />
        </div>
      </div>
    </div>
  );
}
