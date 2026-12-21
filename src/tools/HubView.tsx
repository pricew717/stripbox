import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FileText, Gauge, ImageOff, ScanEye } from 'lucide-react';
import { Dropzone } from '../components/Dropzone';
import { PasteQuickBar } from '../components/PasteQuickBar';
import { useWorkbench } from '../context/WorkbenchContext';
import { useLocale } from '../locales/useLocale';
import { validateImageFile } from '../utils/canvas';
import { createSampleImageFile } from '../utils/sampleImage';

const TOOL_ICONS = {
  '/exif': ScanEye,
  '/redact': ImageOff,
  '/compress': Gauge,
  '/pdf': FileText,
} as const;

export const HubView: React.FC = () => {
  const t = useLocale();
  const navigate = useNavigate();
  const { queueFilesForRoute, setActiveImage, showToast } = useWorkbench();
  const [loadingSample, setLoadingSample] = useState(false);

  const handleLoadSample = async () => {
    setLoadingSample(true);
    try {
      const sample = await createSampleImageFile();
      setActiveImage(sample);
      navigate('/exif');
    } catch {
      showToast(t.common.errorLoadImage, 'error');
    } finally {
      setLoadingSample(false);
    }
  };

  const handleUniversalFiles = async (files: File[]) => {
    if (files.length === 0) return;
    const pdfs = files.filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
    );
    if (pdfs.length > 0) {
      queueFilesForRoute(pdfs, '/pdf');
      navigate('/pdf');
      return;
    }
    const first = files[0];
    if (first.type.startsWith('image/') || /\.(jpe?g|png|webp|avif)$/i.test(first.name)) {
      const valid = await validateImageFile(first);
      if (!valid) {
        showToast(t.common.errorLoadImage, 'error');
        return;
      }
      setActiveImage(first);
      navigate('/exif');
      return;
    }
    showToast(t.common.errorUnsupportedFile, 'error');
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-7 px-4 py-14 md:py-20">
      <PasteQuickBar />

      <div className="text-center">
        <h1
          id="main-heading"
          tabIndex={-1}
          className="font-sans text-3xl font-semibold tracking-tight text-ink sm:text-[34px]"
        >
          {t.hub.heading}
        </h1>
        <p className="mx-auto mt-2.5 max-w-lg font-sans text-[15px] leading-relaxed text-ink-muted">
          {t.hub.subheading}
        </p>
      </div>

      <Dropzone
        accept="image/*,.pdf,application/pdf"
        multiple
        label={t.common.dropImageOrPdf}
        sublabel={t.hub.quickDropHint}
        onFiles={(files) => void handleUniversalFiles(files)}
        compact
        sampleAction={{
          label: t.common.trySampleImage,
          onClick: () => void handleLoadSample(),
          disabled: loadingSample,
        }}
      />

      {/* Compact 4-item inline tool row */}
      <nav
        aria-label="Tools"
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        {t.hub.tools.map((tool) => {
          const Icon = TOOL_ICONS[tool.route as keyof typeof TOOL_ICONS];
          return (
            <Link
              key={tool.route}
              to={tool.route}
              className="group flex flex-col gap-1.5 rounded-xl border border-hairline bg-surface p-4 transition-colors hover:border-hairline-strong hover:bg-surface-raised/50"
            >
              <div className="flex items-center gap-2 text-ink">
                <Icon className="h-4 w-4 shrink-0 text-ink-muted transition-colors group-hover:text-ink" aria-hidden="true" />
                <span className="font-sans text-[15px] font-medium">{tool.title}</span>
              </div>
              <p className="font-sans text-[13px] text-ink-muted">{tool.detail}</p>
            </Link>
          );
        })}
      </nav>
    </div>
  );
};
