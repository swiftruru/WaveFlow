import { useId, type CSSProperties, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";

import { ToggleSwitch } from "../../common/ToggleSwitch";

/**
 * The kinds of control a lyrics style card is made of: a slider with its
 * value beside its name, a colour well, a switch, and a button that
 * opens a dialog to choose from. They sit in the card's two-column grid,
 * one cell each.
 *
 * The first two are a `<label>` around their native control, so the name
 * is the control's accessible name and a click on it reaches the
 * control. The switch names itself through `ToggleSwitch`, and the
 * button is named by its label and its value together.
 */

const FIELD_TEXT = "text-sm text-zinc-700 dark:text-zinc-200";

export function RangeField({
  label,
  valueText,
  spokenValue,
  min,
  max,
  step,
  value,
  onChange,
}: {
  label: string;
  /** The value as shown beside the name: `36px`, `15%`, `None`. */
  valueText: ReactNode;
  /** What a screen reader says for the value, when the number alone
   *  would mislead: a letter spacing of `0.15` is shown as `15%`. */
  spokenValue?: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className={`flex flex-col gap-1 ${FIELD_TEXT}`}>
      <span className="flex justify-between">
        {label}
        <span className="tabular-nums text-zinc-500">{valueText}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={spokenValue}
        onChange={(e) => onChange(Number(e.target.value))}
        className="accent-emerald-500"
      />
    </label>
  );
}

export function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  /** `#rrggbb`, the only form a colour well takes. */
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className={`flex items-center justify-between gap-3 ${FIELD_TEXT}`}>
      {label}
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-12 cursor-pointer rounded border border-zinc-200 dark:border-zinc-700 bg-transparent"
      />
    </label>
  );
}

export function PickerField({
  label,
  valueText,
  valueStyle,
  note,
  onOpen,
}: {
  label: string;
  /** What is chosen now, written on the button. */
  valueText: string;
  /** How to draw that value: a font's name in the font itself. */
  valueStyle?: CSSProperties;
  /** A line under the field, for a choice that cannot be honoured. */
  note?: string;
  onOpen: () => void;
}) {
  const labelId = useId();
  const valueId = useId();
  return (
    <div className={`flex flex-col gap-1 ${FIELD_TEXT}`}>
      <div className="flex items-center justify-between gap-3">
        <span id={labelId} className="shrink-0">
          {label}
        </span>
        <button
          type="button"
          onClick={onOpen}
          aria-haspopup="dialog"
          aria-labelledby={`${labelId} ${valueId}`}
          className="flex min-w-0 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 transition-colors hover:bg-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-800"
        >
          <span id={valueId} dir="auto" className="truncate" style={valueStyle}>
            {valueText}
          </span>
          <ChevronRight
            size={14}
            aria-hidden="true"
            className="shrink-0 text-zinc-400 rtl:rotate-180"
          />
        </button>
      </div>
      {note && <p className="settings-description text-xs">{note}</p>}
    </div>
  );
}

export function ToggleField({
  label,
  enabled,
  onToggle,
  disabled,
}: {
  label: string;
  /** `null` while the setting is not known, as `ToggleSwitch` takes it. */
  enabled: boolean | null;
  onToggle: () => void;
  disabled?: boolean;
}) {
  return (
    <div className={`flex items-center justify-between gap-3 ${FIELD_TEXT}`}>
      <span>{label}</span>
      <ToggleSwitch
        enabled={enabled}
        onToggle={onToggle}
        label={label}
        disabled={disabled}
      />
    </div>
  );
}
