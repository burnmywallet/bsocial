import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { ReportDialog } from './ReportDialog';
import type { ReportTarget } from '@/lib/types';

interface ReportRequest {
  targetType: ReportTarget;
  targetId: string;
  label: string;
}

const ReportContext = createContext<{ report: (request: ReportRequest) => void } | null>(null);

/**
 * One report dialog for the whole app.
 *
 * A context menu cannot render the dialog itself: the menu closes the moment a
 * command runs. The dialog lives here, above the screens, and a command only asks
 * for it.
 */
export function ReportProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<ReportRequest | null>(null);
  const report = useCallback((next: ReportRequest) => setRequest(next), []);
  const value = useMemo(() => ({ report }), [report]);

  return (
    <ReportContext.Provider value={value}>
      {children}
      {request ? (
        <ReportDialog
          targetType={request.targetType}
          targetId={request.targetId}
          label={request.label}
          open
          onOpenChange={(open) => {
            if (!open) setRequest(null);
          }}
        />
      ) : null}
    </ReportContext.Provider>
  );
}

export function useReport(): (request: ReportRequest) => void {
  const context = useContext(ReportContext);
  return context?.report ?? (() => {});
}
