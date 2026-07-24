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
      <p className="mb-1 text-[9px] font-bold uppercase tracking-[0.18em] text-[#a06a51]">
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
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className="sr-only">{label}</legend>
      <div className="grid grid-cols-2 gap-1 rounded-full bg-[#e9e6de] p-1">
        {options.map((option) => (
          <button
            aria-pressed={value === option.value}
            className={`rounded-full px-3 py-2 text-[11px] transition ${
              value === option.value
                ? "bg-white font-semibold text-[#292b27] shadow-sm"
                : "text-[#75776f] hover:text-[#292b27]"
            }`}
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
}) {
  return (
    <label className={`block ${disabled ? "opacity-45" : ""}`}>
      <span className="mb-2 flex items-baseline justify-between text-[11px] text-[#686a63]">
        <span>{label}</span>
        <span className="font-mono text-[10px] font-semibold text-[#33352f]">
          {Number.isInteger(step) ? Math.round(value) : value.toFixed(1)}
          {unit}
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
