import React, { useEffect, useId, useRef } from 'react';

interface RangeSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  displayValue?: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}

export const RangeSlider: React.FC<RangeSliderProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  displayValue,
  disabled = false,
  onChange,
}) => {
  const id = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.setProperty('--attr-min', String(min));
    el.style.setProperty('--attr-max', String(max));
    el.style.setProperty('--control-value', String(value));
  }, [value, min, max]);

  const shownValue = displayValue ?? `${value}${unit}`;

  return (
    <div className="flex flex-col gap-1">
      <div
        className={[
          'flex items-center justify-between gap-2 transition-opacity',
          disabled ? 'opacity-60' : '',
        ].join(' ')}
      >
        <label htmlFor={id} className="font-sans text-xs font-medium text-ink-muted">
          {label}
        </label>
        <span className="font-mono text-xs font-medium text-ink">{shownValue}</span>
      </div>
      <input
        ref={inputRef}
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={shownValue}
        onChange={(e) => onChange(Number(e.target.value))}
        className="nt-slider"
      />
    </div>
  );
};
