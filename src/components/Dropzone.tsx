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
}

export const Dropzone: React.FC<DropzoneProps> = ({
  accept,
  multiple = false,
  label,
  sublabel,
  onFiles,
  compact = false,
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
        'flex flex-col items-center justify-center border border-dashed text-center transition-colors',
        isDragging
          ? 'border-signal bg-surface-raised'
          : 'border-hairline-strong bg-surface hover:border-ink-muted',
        compact ? 'px-4 py-6' : 'px-6 py-12',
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

      <div className="mb-3 flex h-10 w-10 items-center justify-center border border-hairline-strong bg-canvas text-signal">
        <Upload className="h-5 w-5" aria-hidden="true" />
      </div>

      <p className="font-sans text-sm font-medium text-ink">{label}</p>
      <p className="mt-1 font-mono text-[11px] tracking-wide text-ink-muted">{sublabel}</p>

      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="mt-4 inline-flex min-h-[36px] items-center gap-2 border border-signal bg-signal px-4 py-1.5 font-mono text-xs font-semibold tracking-wider text-canvas hover:bg-signal-hover"
      >
        {t.common.selectFile}
      </button>
    </div>
  );
};
