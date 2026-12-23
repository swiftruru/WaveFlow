import { useId, type ReactNode } from "react";
import { RotateCcw } from "lucide-react";

/**
 * The controls of a lyrics view's text style
 * ([`LyricsTextStyleEditor`](./LyricsTextStyleEditor.tsx)): a slider and
 * a colour well that can each stand unset. Unset, the view is left as
 * its skin draws it, so the control says "Default" where its value would
 * be and rests where the classic layout has it. Touching it sets a
 * value; the arrow beside the value takes it back.
 */

const FIELD_TEXT = "text-sm text-zinc-700 dark:text-zinc-200";

/** The value, or "Default", and the button that goes back to it. The
 *  button keeps its place while there is nothing to go back to, so the
 *  row does not move when a value appears. */
function ValueAndReset({
  set,
  children,
  resetLabel,
  onReset,
}: {
  set: boolean;
  children: ReactNode;
  resetLabel: string;
  onReset: () => void;
}) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="tabular-nums text-zinc-500">{children}</span>
      <button
        type="button"
        onClick={onReset}
        disabled={!set}
        aria-label={resetLabel}
        title={resetLabel}
        className={`rounded p-0.5 text-zinc-400 transition-colors hover:text-zinc-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:hover:text-zinc-200 ${
          set ? "" : "invisible"
        }`}
      >
        <RotateCcw size={12} aria-hidden="true" />
      </button>
    </span>
  );
}

export function OptionalRangeField({
  label,
  value,
  resting,
  valueText,
  spokenValue,
  defaultText,
  resetLabel,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  /** The chosen value, or `null` while the view keeps its own. */
  value: number | null;
  /** Where the slider rests while unset. */
  resting: number;
  /** The chosen value as shown beside the name: `36px`, `15%`. */
  valueText: string;
  /** What a screen reader says for a chosen value, when the number alone
   *  would mislead. */
  spokenValue?: string;
  /** "Default", shown and said while unset. */
  defaultText: string;
  resetLabel: string;
  min: number;
  max: number;
  step: number;
  onChange: (value: number | null) => void;
}) {
  const id = useId();
  const set = value !== null;
  return (
    <div className={`flex flex-col gap-1 ${FIELD_TEXT}`}>
      <span className="flex items-center justify-between gap-2">
        <label htmlFor={id}>{label}</label>
        <ValueAndReset
          set={set}
          resetLabel={resetLabel}
          onReset={() => onChange(null)}
        >
          {set ? valueText : defaultText}
        </ValueAndReset>
      </span>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value ?? resting}
        aria-valuetext={set ? (spokenValue ?? valueText) : defaultText}
        onChange={(e) => onChange(Number(e.target.value))}
        className="accent-emerald-500"
      />
    </div>
  );
}

export function OptionalColorField({
  label,
  value,
  resting,
  defaultText,
  resetLabel,
  onChange,
}: {
  label: string;
  /** `#rrggbb`, or `null` while the view keeps its own colour. */
  value: string | null;
  /** What the well shows while unset. */
  resting: string;
  defaultText: string;
  resetLabel: string;
  onChange: (value: string | null) => void;
}) {
  const id = useId();
  const set = value !== null;
  return (
    <div className={`flex items-center justify-between gap-3 ${FIELD_TEXT}`}>
      <label htmlFor={id}>{label}</label>
      <span className="flex items-center gap-2">
        <ValueAndReset
          set={set}
          resetLabel={resetLabel}
          onReset={() => onChange(null)}
        >
          {set ? value : defaultText}
        </ValueAndReset>
        <input
          id={id}
          type="color"
          value={value ?? resting}
          onChange={(e) => onChange(e.target.value)}
          className="h-8 w-12 cursor-pointer rounded border border-zinc-200 dark:border-zinc-700 bg-transparent"
        />
      </span>
    </div>
  );
}
