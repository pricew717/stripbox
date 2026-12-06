import { useCallback, useEffect, useRef, useState } from 'react';

export function useCopyFeedback(durationMs = 2000) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  const resetCopied = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setCopied(false);
  }, []);

  const triggerCopied = useCallback(() => {
    resetCopied();
    setCopied(true);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setCopied(false);
    }, durationMs);
  }, [durationMs, resetCopied]);

  useEffect(() => resetCopied, [resetCopied]);

  return { copied, triggerCopied, resetCopied };
}
