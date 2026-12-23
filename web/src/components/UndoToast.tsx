import { useEffect, useState } from 'react';

interface UndoToastProps {
  message: string | null;
  onUndo: () => void;
  onDismiss: () => void;
  durationMs?: number;
}

export function UndoToast({ message, onUndo, onDismiss, durationMs = 5000 }: UndoToastProps) {
  const [secondsLeft, setSecondsLeft] = useState(Math.ceil(durationMs / 1000));

  useEffect(() => {
    if (!message) return;
    setSecondsLeft(Math.ceil(durationMs / 1000));
    const timer = window.setTimeout(onDismiss, durationMs);
    const interval = window.setInterval(() => {
      setSecondsLeft((s) => Math.max(1, s - 1));
    }, 1000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
    };
  }, [message, durationMs, onDismiss]);

  if (!message) return null;

  return (
    <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-md bg-[#0F2D59] text-white rounded-xl px-4 py-3 shadow-lg flex items-center justify-between gap-4">
      <span className="text-xs md:text-sm truncate">{message}</span>
      <button
        type="button"
        onClick={onUndo}
        className="text-xs md:text-sm font-bold text-[#E5BD60] hover:text-[#F6D685] shrink-0 cursor-pointer"
      >
        撤销 ({secondsLeft}s)
      </button>
    </div>
  );
}
