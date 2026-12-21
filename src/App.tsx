import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Footer } from './components/Footer';
import { StatusToast } from './components/StatusToast';
import { TopBar } from './components/TopBar';
import { WorkbenchProvider, useWorkbench, type TargetToolRoute } from './context/WorkbenchContext';
import { useLocale } from './locales/useLocale';
import { CompressTool } from './tools/CompressTool';
import { ExifTool } from './tools/ExifTool';
import { HubView } from './tools/HubView';
import { PdfTool } from './tools/PdfTool';
import { RedactTool } from './tools/RedactTool';
import { validateImageFile } from './utils/canvas';

const ROUTE_SHORTCUTS: Record<string, TargetToolRoute> = {
  '1': '/exif',
  '2': '/redact',
  '3': '/compress',
  '4': '/pdf',
};

const WorkbenchShell: React.FC = () => {
  const t = useLocale();
  const location = useLocation();
  const navigate = useNavigate();
  const { setActiveImage, setPastedHubImageFromFile, showToast } = useWorkbench();

  // Dynamic document.title, canonical, meta description, and social tags per route
  useEffect(() => {
    const normalizedPath = location.pathname.replace(/\/+$/, '') || '/';
    const routeMeta =
      normalizedPath === '/exif'
        ? t.routes.exif
        : normalizedPath === '/redact'
          ? t.routes.redact
          : normalizedPath === '/compress'
            ? t.routes.compress
            : normalizedPath === '/pdf'
              ? t.routes.pdf
              : t.routes.hub;

    document.title = routeMeta.title;

    const canonicalUrl =
      normalizedPath === '/'
        ? 'https://stripbox.vercel.app/'
        : `https://stripbox.vercel.app${normalizedPath}`;

    const setMetaContent = (selector: string, attrName: 'name' | 'property', attrKey: string, content: string) => {
      let el = document.querySelector<HTMLMetaElement>(selector);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attrName, attrKey);
        document.head.appendChild(el);
      }
      el.setAttribute('content', content);
    };

    setMetaContent('meta[name="description"]', 'name', 'description', routeMeta.description);
    setMetaContent('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
    setMetaContent('meta[property="og:title"]', 'property', 'og:title', routeMeta.title);
    setMetaContent('meta[property="og:description"]', 'property', 'og:description', routeMeta.description);
    setMetaContent('meta[name="twitter:title"]', 'name', 'twitter:title', routeMeta.title);
    setMetaContent(
      'meta[name="twitter:description"]',
      'name',
      'twitter:description',
      routeMeta.description,
    );

    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    canonical.setAttribute('href', canonicalUrl);
  }, [location.pathname, t.routes]);

  // Global keyboard shortcuts (1-4)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const nextRoute = ROUTE_SHORTCUTS[e.key];
      if (nextRoute) {
        e.preventDefault();
        navigate(nextRoute);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate]);

  // Prevent browser from opening dropped files when user misses a dropzone
  useEffect(() => {
    const hasFiles = (e: DragEvent) =>
      Boolean(e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files'));

    const onDragOver = (e: DragEvent) => {
      if (hasFiles(e)) {
        e.preventDefault();
      }
    };
    const onDrop = (e: DragEvent) => {
      if (hasFiles(e)) {
        e.preventDefault();
      }
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  // Global Ctrl+V clipboard image ingestion
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const normalizedPath = location.pathname.replace(/\/+$/, '') || '/';
      if (normalizedPath === '/pdf') {
        return;
      }

      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (!blob) continue;
          const ext = item.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
          const file = new File([blob], `clipboard-image.${ext}`, { type: item.type });

          void (async () => {
            const valid = await validateImageFile(file);
            if (!valid) {
              showToast(t.common.errorLoadImage, 'error');
              return;
            }
            setActiveImage(file);
            if (
              normalizedPath !== '/exif' &&
              normalizedPath !== '/redact' &&
              normalizedPath !== '/compress'
            ) {
              setPastedHubImageFromFile(file);
              if (normalizedPath !== '/') {
                navigate('/');
              }
            }
          })();
          break;
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [
    location.pathname,
    navigate,
    setActiveImage,
    setPastedHubImageFromFile,
    showToast,
    t.common.errorLoadImage,
  ]);

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <TopBar />
      <main id="main-content" tabIndex={-1} className="flex-1 scroll-mt-24">
        <Routes>
          <Route path="/" element={<HubView />} />
          <Route path="/exif" element={<ExifTool />} />
          <Route path="/redact" element={<RedactTool />} />
          <Route path="/compress" element={<CompressTool />} />
          <Route path="/pdf" element={<PdfTool />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <Footer />
      <StatusToast />
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <WorkbenchProvider>
        <WorkbenchShell />
      </WorkbenchProvider>
    </BrowserRouter>
  );
};

export default App;
