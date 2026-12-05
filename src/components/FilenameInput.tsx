import React, { useId } from 'react';
import { useLocale } from '../locales/useLocale';

interface FilenameInputProps {
  value: string;
  onChange: (value: string) => void;
  extension: string;
  label?: string;
  disabled?: boolean;
}

export const FilenameInput: React.FC<FilenameInputProps> = ({
  value,
  onChange,
  extension,
  label,
  disabled = false,
}) => {
  const t = useLocale();
  const id = useId();
  const cleanExt = extension.replace(/^\./, '').toLowerCase();

  return (
    <div className="flex flex-col gap-1">
      <label
        htmlFor={id}
        className="font-mono text-[11px] uppercase tracking-wider text-ink-muted"
      >
        {label ?? t.common.outputFilenameLabel}
      </label>
      <div className="flex items-stretch border border-hairline-strong bg-canvas focus-within:border-signal">
        <input
          id={id}
          type="text"
          value={value}
          disabled={disabled}
          spellCheck={false}
          autoComplete="off"
          placeholder={t.common.outputFilenamePlaceholder}
          onChange={(e) => onChange(e.target.value)}
          className="min-w-0 flex-1 bg-transparent px-2.5 py-1.5 font-mono text-xs text-ink placeholder:text-ink-dim focus:outline-none disabled:opacity-50"
        />
        <span
          aria-label={`Locked extension .${cleanExt}`}
          className="shrink-0 select-none border-l border-hairline bg-surface-raised px-2.5 py-1.5 font-mono text-xs text-ink-muted"
        >
          .{cleanExt}
        </span>
      </div>
    </div>
  );
};
