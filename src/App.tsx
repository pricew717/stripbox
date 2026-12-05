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
  const { queueFileForRoute, setPastedHubImageFromFile } = useWorkbench();

  // Dynamic document.title and meta description per route
  useEffect(() => {
    const path = location.pathname;
    const routeMeta =
      path === '/exif'
        ? t.routes.exif
        : path === '/redact'
          ? t.routes.redact
          : path === '/compress'
            ? t.routes.compress
            : path === '/pdf'
              ? t.routes.pdf
              : t.routes.hub;

    document.title = routeMeta.title;
    const desc = document.querySelector('meta[name="description"]');
    if (desc) {
      desc.setAttribute('content', routeMeta.description);
    }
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

  // Global Ctrl+V clipboard image ingestion
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (!blob) continue;
          const ext = item.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
          const file = new File([blob], `clipboard-image.${ext}`, { type: item.type });

          const current = location.pathname;
          if (current === '/exif' || current === '/redact' || current === '/compress') {
            queueFileForRoute(file, current);
          } else {
            setPastedHubImageFromFile(file);
            if (current !== '/') {
              navigate('/');
            }
          }
          break;
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [location.pathname, navigate, queueFileForRoute, setPastedHubImageFromFile]);

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <TopBar />
      <main id="main-content" className="flex-1">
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
