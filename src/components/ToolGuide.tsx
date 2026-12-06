import React from 'react';

export interface ToolGuideCopy {
  heading: string;
  whenToUseTitle: string;
  whenToUse: string;
  beforeAfterTitle: string;
  beforeLabel: string;
  beforeText: string;
  afterLabel: string;
  afterText: string;
  localTitle: string;
  localText: string;
}

interface ToolGuideProps {
  guide: ToolGuideCopy;
}

export const ToolGuide: React.FC<ToolGuideProps> = ({ guide }) => {
  return (
    <section
      aria-label={guide.heading}
      className="mt-12 border-t border-hairline pt-8"
    >
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <div className="rounded-xl border border-hairline bg-surface p-5">
          <h2 className="font-sans text-sm font-semibold text-ink">
            {guide.whenToUseTitle}
          </h2>
          <p className="mt-2 font-sans text-sm leading-relaxed text-ink-muted">
            {guide.whenToUse}
          </p>
        </div>

        <div className="rounded-xl border border-hairline bg-surface p-5">
          <h2 className="font-sans text-sm font-semibold text-ink">
            {guide.beforeAfterTitle}
          </h2>
          <dl className="mt-2 flex flex-col gap-2 font-sans text-sm leading-relaxed">
            <div>
              <dt className="inline font-medium text-ink">{guide.beforeLabel}: </dt>
              <dd className="inline text-ink-muted">{guide.beforeText}</dd>
            </div>
            <div>
              <dt className="inline font-medium text-ink">{guide.afterLabel}: </dt>
              <dd className="inline text-ink-muted">{guide.afterText}</dd>
            </div>
          </dl>
        </div>

        <div className="rounded-xl border border-hairline bg-surface p-5">
          <h2 className="font-sans text-sm font-semibold text-ink">
            {guide.localTitle}
          </h2>
          <p className="mt-2 font-sans text-sm leading-relaxed text-ink-muted">
            {guide.localText}
          </p>
        </div>
      </div>
    </section>
  );
};
