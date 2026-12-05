import React, { useId, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { useLocale } from '../locales/useLocale';

interface DropzoneProps {
  accept: string;
  multiple?: boolean;
  label: string;
  sublabel: string;
  onFiles: (files: File[]) => void;
  compact?: boolean;
  sampleAction?: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
  };
}

export const Dropzone: React.FC<DropzoneProps> = ({
  accept,
  multiple = false,
  label,
  sublabel,
  onFiles,
  compact = false,
  sampleAction,
}) => {
  const t = useLocale();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFileList = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    onFiles(Array.from(list));
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!isDragging) setIsDragging(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);
        handleFileList(e.dataTransfer?.files ?? null);
      }}
      className={[
        'flex flex-col items-center justify-center rounded-xl border border-dashed text-center transition-colors',
        isDragging
          ? 'border-ink bg-surface-raised'
          : 'border-hairline-strong bg-surface hover:border-ink-muted',
        compact ? 'px-6 py-12' : 'px-6 py-16 md:py-20',
      ].join(' ')}
    >
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={accept}
        multiple={multiple}
        className="visually-hidden"
        onChange={(e) => {
          handleFileList(e.target.files);
          e.target.value = '';
        }}
      />

      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-hairline bg-canvas text-ink">
        <Upload className="h-5 w-5" aria-hidden="true" />
      </div>

      <p className="font-sans text-base font-medium text-ink">{label}</p>
      <p className="mt-1.5 font-sans text-sm text-ink-muted">{sublabel}</p>

      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="mt-6 inline-flex min-h-[42px] items-center gap-2 rounded-[10px] bg-action px-5 py-2.5 font-sans text-sm font-medium text-action-ink transition-colors hover:bg-action-hover"
      >
        {t.common.selectFile}
      </button>

      {sampleAction && (
        <button
          type="button"
          disabled={sampleAction.disabled}
          onClick={sampleAction.onClick}
          className="mt-3 font-sans text-sm text-ink-muted underline decoration-hairline-strong underline-offset-4 transition-colors hover:text-ink disabled:opacity-50"
        >
          {sampleAction.label}
        </button>
      )}
    </div>
  );
};
