import type { ReactNode } from "react";

import { ToggleSwitch } from "../../common/ToggleSwitch";

/**
 * The three kinds of control a lyrics style card is made of: a slider
 * with its value beside its name, a colour well, a switch. They sit in
 * the card's two-column grid, one cell each.
 *
 * Each is a `<label>` around its native control (the switch names itself
 * through `ToggleSwitch`), so the name is the control's accessible name
 * and a click on it reaches the control.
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
