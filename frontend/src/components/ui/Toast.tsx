import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { CheckCircle2, Info, XCircle } from 'lucide-react';

type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastApi {
  push: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  /**
   * One toast per message.
   *
   * Repeating an action repeats its confirmation, and stacking the same sentence twice
   * reads like a bug rather than feedback. A repeated message replaces the old one and
   * restarts its timer; at most three different toasts are visible at once.
   */
  const push = useCallback((message: string, tone: ToastTone = 'info') => {
    const id = Date.now() + Math.random();
    setItems((current) => [...current.filter((item) => item.message !== message), { id, message, tone }].slice(-3));
    window.setTimeout(() => {
      setItems((current) => current.filter((item) => item.id !== id));
    }, 4200);
  }, []);

  const value = useMemo(() => ({ push }), [push]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* A snackbar sits above the tab bar on a phone, so it never covers the
          navigation a person may be reaching for. */}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--tab-bar-h)+var(--safe-bottom)+12px)] z-[60] flex flex-col items-center gap-2 px-4 lg:bottom-6"
        role="status"
        aria-live="polite"
      >
        {items.map((item) => (
          <div key={item.id} className="snackbar pointer-events-auto">
            {item.tone === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 text-[color:var(--success)]" aria-hidden />
            ) : item.tone === 'error' ? (
              <XCircle className="mt-0.5 h-4 w-4 text-[color:var(--danger)]" aria-hidden />
            ) : (
              <Info className="mt-0.5 h-4 w-4 text-[color:var(--primary-text)]" aria-hidden />
            )}
            <span>{item.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside ToastProvider');
  return context;
}
