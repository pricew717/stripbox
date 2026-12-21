import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import type { LoadedPdfSource, PdfPageItem } from '../utils/pdf';
import type { RedactionMode, RedactionRegion } from '../utils/redact';

export type TargetToolRoute = '/exif' | '/redact' | '/compress' | '/pdf';

export interface ActiveImagePayload {
  file: File;
  id: number;
}

export interface PendingFilesPayload {
  files: File[];
  targetRoute: TargetToolRoute;
  id: number;
}

export interface PastedHubImage {
  file: File;
  previewUrl: string;
}

export interface ToastMessage {
  id: number;
  message: string;
  tone: 'success' | 'info' | 'error';
}

export interface RedactSessionState {
  imageId: number | null;
  regions: RedactionRegion[];
  redoStack: RedactionRegion[];
  mode: RedactionMode;
  pixelSize: number;
  blurRadius: number;
  exportFormat: 'image/png' | 'image/jpeg';
  outputName: string;
}

export type PdfMetadataStatus = 'detected' | 'staged' | 'wiped';

export interface PdfSessionState {
  sources: Map<string, LoadedPdfSource>;
  pages: PdfPageItem[];
  stripMetadata: boolean;
  metadataStatus: PdfMetadataStatus;
  outputName: string;
  userEditedName: boolean;
}

const DEFAULT_REDACT_STATE: RedactSessionState = {
  imageId: null,
  regions: [],
  redoStack: [],
  mode: 'solid',
  pixelSize: 18,
  blurRadius: 18,
  exportFormat: 'image/png',
  outputName: '',
};

const createInitialPdfState = (): PdfSessionState => ({
  sources: new Map(),
  pages: [],
  stripMetadata: true,
  metadataStatus: 'detected',
  outputName: '',
  userEditedName: false,
});

interface WorkbenchContextValue {
  pendingFiles: PendingFilesPayload | null;
  queueFilesForRoute: (files: File[], targetRoute: TargetToolRoute) => void;
  consumePendingFiles: (route: TargetToolRoute) => File[];
  pastedHubImage: PastedHubImage | null;
  setPastedHubImageFromFile: (file: File) => void;
  clearPastedHubImage: () => void;
  activeImage: ActiveImagePayload | null;
  setActiveImage: (file: File | null) => void;
  clearActiveImage: () => void;
  redactState: RedactSessionState;
  setRedactState: React.Dispatch<React.SetStateAction<RedactSessionState>>;
  pdfState: PdfSessionState;
  setPdfState: React.Dispatch<React.SetStateAction<PdfSessionState>>;
  offlineReady: boolean;
  isOnline: boolean;
  toast: ToastMessage | null;
  showToast: (message: string, tone?: 'success' | 'info' | 'error') => void;
  dismissToast: () => void;
}

const WorkbenchContext = createContext<WorkbenchContextValue | null>(null);

export const WorkbenchProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const nextImageIdRef = useRef<number>(1);
  const [pendingFiles, setPendingFiles] = useState<PendingFilesPayload | null>(null);
  const [pastedHubImage, setPastedHubImage] = useState<PastedHubImage | null>(null);
  const [activeImage, setActiveImageState] = useState<ActiveImagePayload | null>(null);
  const [redactState, setRedactState] = useState<RedactSessionState>(DEFAULT_REDACT_STATE);
  const [pdfState, setPdfState] = useState<PdfSessionState>(createInitialPdfState);
  const pdfPagesRef = useRef<PdfPageItem[]>([]);
  pdfPagesRef.current = pdfState.pages;

  const [offlineReady, setOfflineReady] = useState<boolean>(
    () => typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller),
  );
  const [isOnline, setIsOnline] = useState<boolean>(
    () => (typeof navigator !== 'undefined' ? navigator.onLine : true),
  );
  const [toast, setToast] = useState<ToastMessage | null>(null);

  useEffect(() => {
    const updateSW = registerSW({
      immediate: true,
      onOfflineReady() {
        setOfflineReady(true);
      },
      onRegisteredSW(_swUrl, registration) {
        if (registration?.active) {
          setOfflineReady(true);
        }
      },
    });
    void updateSW;
  }, []);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      setToast(null);
    }, 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    return () => {
      if (pastedHubImage) {
        URL.revokeObjectURL(pastedHubImage.previewUrl);
      }
    };
  }, [pastedHubImage]);

  // Revoke remaining PDF thumbnail object URLs only when the whole workbench unmounts
  useEffect(() => {
    return () => {
      for (const p of pdfPagesRef.current) {
        URL.revokeObjectURL(p.thumbnailUrl);
      }
    };
  }, []);

  const queueFilesForRoute = useCallback((files: File[], targetRoute: TargetToolRoute) => {
    if (files.length === 0) return;
    setPendingFiles({ files, targetRoute, id: Date.now() + Math.random() });
  }, []);

  const consumePendingFiles = useCallback(
    (route: TargetToolRoute): File[] => {
      if (pendingFiles && pendingFiles.targetRoute === route) {
        const files = pendingFiles.files;
        setPendingFiles(null);
        return files;
      }
      return [];
    },
    [pendingFiles],
  );

  const setPastedHubImageFromFile = useCallback((file: File) => {
    const previewUrl = URL.createObjectURL(file);
    setPastedHubImage((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return { file, previewUrl };
    });
  }, []);

  const clearPastedHubImage = useCallback(() => {
    setPastedHubImage((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  }, []);

  const setActiveImage = useCallback((file: File | null) => {
    if (!file) {
      setActiveImageState(null);
      setRedactState((prev) => ({
        ...prev,
        imageId: null,
        regions: [],
        redoStack: [],
        outputName: '',
      }));
      return;
    }
    const id = nextImageIdRef.current++;
    setActiveImageState({ file, id });
  }, []);

  const clearActiveImage = useCallback(() => {
    setActiveImageState(null);
    setRedactState((prev) => ({
      ...prev,
      imageId: null,
      regions: [],
      redoStack: [],
      outputName: '',
    }));
    setPastedHubImage((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  }, []);

  const showToast = useCallback((message: string, tone: 'success' | 'info' | 'error' = 'info') => {
    setToast({ id: Date.now(), message, tone });
  }, []);

  const dismissToast = useCallback(() => setToast(null), []);

  return (
    <WorkbenchContext.Provider
      value={{
        pendingFiles,
        queueFilesForRoute,
        consumePendingFiles,
        pastedHubImage,
        setPastedHubImageFromFile,
        clearPastedHubImage,
        activeImage,
        setActiveImage,
        clearActiveImage,
        redactState,
        setRedactState,
        pdfState,
        setPdfState,
        offlineReady,
        isOnline,
        toast,
        showToast,
        dismissToast,
      }}
    >
      {children}
    </WorkbenchContext.Provider>
  );
};

export function useWorkbench(): WorkbenchContextValue {
  const ctx = useContext(WorkbenchContext);
  if (!ctx) {
    throw new Error('useWorkbench must be used inside WorkbenchProvider.');
  }
  return ctx;
}
