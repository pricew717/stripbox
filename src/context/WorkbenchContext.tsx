import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

export type TargetToolRoute = '/exif' | '/redact' | '/compress' | '/pdf';

export interface ActiveImagePayload {
  file: File;
  id: number;
}

export interface PendingFilePayload {
  file: File;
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

interface WorkbenchContextValue {
  pendingFile: PendingFilePayload | null;
  queueFileForRoute: (file: File, targetRoute: TargetToolRoute) => void;
  consumePendingFile: (route: TargetToolRoute) => File | null;
  pastedHubImage: PastedHubImage | null;
  setPastedHubImageFromFile: (file: File) => void;
  clearPastedHubImage: () => void;
  activeImage: ActiveImagePayload | null;
  setActiveImage: (file: File | null) => void;
  clearActiveImage: () => void;
  offlineReady: boolean;
  isOnline: boolean;
  toast: ToastMessage | null;
  showToast: (message: string, tone?: 'success' | 'info' | 'error') => void;
  dismissToast: () => void;
}

const WorkbenchContext = createContext<WorkbenchContextValue | null>(null);

export const WorkbenchProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const nextImageIdRef = useRef<number>(1);
  const [pendingFile, setPendingFile] = useState<PendingFilePayload | null>(null);
  const [pastedHubImage, setPastedHubImage] = useState<PastedHubImage | null>(null);
  const [activeImage, setActiveImageState] = useState<ActiveImagePayload | null>(null);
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

  const queueFileForRoute = useCallback((file: File, targetRoute: TargetToolRoute) => {
    setPendingFile({ file, targetRoute, id: Date.now() + Math.random() });
  }, []);

  const consumePendingFile = useCallback(
    (route: TargetToolRoute): File | null => {
      if (pendingFile && pendingFile.targetRoute === route) {
        const file = pendingFile.file;
        setPendingFile(null);
        return file;
      }
      return null;
    },
    [pendingFile],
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
      return;
    }
    const id = nextImageIdRef.current++;
    setActiveImageState({ file, id });
  }, []);

  const clearActiveImage = useCallback(() => {
    setActiveImageState(null);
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
        pendingFile,
        queueFileForRoute,
        consumePendingFile,
        pastedHubImage,
        setPastedHubImageFromFile,
        clearPastedHubImage,
        activeImage,
        setActiveImage,
        clearActiveImage,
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
