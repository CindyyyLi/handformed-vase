import type { ReactNode } from "react";

export function PanelSection({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="border-b border-[#e3e0d8] px-5 py-5 last:border-b-0">
      <p className="mb-1 text-[9px] font-bold uppercase tracking-[0.18em] text-[#728e99]">
        {eyebrow}
      </p>
      <h2 className="mb-4 font-[Georgia] text-[19px] font-normal tracking-[-0.02em]">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  testIdPrefix,
}: {
  label: string;
  options: { value: T; label: string; disabled?: boolean }[];
  value: T;
  onChange: (value: T) => void;
  testIdPrefix?: string;
}) {
  return (
    <fieldset>
      <legend className="sr-only">{label}</legend>
      <div
        className="grid gap-1 rounded-full bg-[#e5e8e7] p-1"
        style={{
          gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`,
        }}
      >
        {options.map((option) => (
          <button
            aria-pressed={value === option.value}
            className={`rounded-full px-2 py-2 text-[10px] transition ${
              value === option.value
                ? "bg-white font-semibold text-[#253036] shadow-sm"
                : "text-[#747c7d] hover:text-[#253036]"
            } disabled:cursor-not-allowed disabled:opacity-40`}
            data-testid={
              testIdPrefix ? `${testIdPrefix}-${option.value}` : undefined
            }
            disabled={option.disabled}
            key={option.value}
            onClick={() => onChange(option.value)}
            type="button"
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function RangeControl({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
  testId,
  disabled,
  formatValue,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (value: number) => void;
  testId?: string;
  disabled?: boolean;
  formatValue?: (value: number) => string;
}) {
  const displayed = formatValue
    ? formatValue(value)
    : `${Number.isInteger(step) ? Math.round(value) : value.toFixed(step < 0.1 ? 2 : 1)}${unit ?? ""}`;
  return (
    <label className={`block ${disabled ? "opacity-45" : ""}`}>
      <span className="mb-2 flex items-baseline justify-between gap-3 text-[11px] text-[#686f70]">
        <span>{label}</span>
        <span className="font-mono text-[10px] font-semibold text-[#293235]">
          {displayed}
        </span>
      </span>
      <input
        aria-label={label}
        className="studio-range"
        data-testid={testId}
        disabled={disabled}
        max={max}
        min={min}
        onChange={(event) => onChange(Number(event.target.value))}
        step={step}
        type="range"
        value={value}
      />
    </label>
  );
}

export function OptionCards<T extends string>({
  label,
  options,
  value,
  onChange,
  columns = 2,
  testIdPrefix,
}: {
  label: string;
  options: { value: T; label: string; description?: string }[];
  value: T;
  onChange: (value: T) => void;
  columns?: number;
  testIdPrefix?: string;
}) {
  return (
    <fieldset>
      <legend className="sr-only">{label}</legend>
      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {options.map((option) => (
          <button
            aria-pressed={value === option.value}
            className={`min-h-14 rounded-xl border px-3 py-2 text-left transition ${
              value === option.value
                ? "border-[#78a4b6] bg-[#eaf3f6]"
                : "border-[#d9dddc] bg-[#fbfcfa] hover:border-[#aeb8b8]"
            }`}
            data-testid={
              testIdPrefix ? `${testIdPrefix}-${option.value}` : undefined
            }
            key={option.value}
            onClick={() => onChange(option.value)}
            type="button"
          >
            <span className="block text-[10px] font-semibold text-[#333b3d]">
              {option.label}
            </span>
            {option.description ? (
              <span className="mt-1 block text-[8px] leading-snug text-[#858d8d]">
                {option.description}
              </span>
            ) : null}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function ToolNote({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-[#dce6e8] bg-[#f1f7f8] p-3 text-[10px] leading-relaxed text-[#647476]">
      {children}
    </p>
  );
}
