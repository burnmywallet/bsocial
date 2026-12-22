import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Flag } from 'lucide-react';
import { api } from '@/lib/api';
import type { ReportReason, ReportTarget } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/core';
import { useI18n } from '@/i18n';

const REASONS: ReportReason[] = [
  'spam',
  'harassment',
  'hate',
  'nudity',
  'violence',
  'scam',
  'impersonation',
  'other',
];

/**
 * Reporting something you can see.
 *
 * The server decides whether the target exists and whether you may see it, and answers the
 * same 404 either way, so this dialog never tells the reporter more than they already know.
 * A second report of the same thing comes back as a conflict and is shown as such.
 */
export function ReportDialog({
  targetType,
  targetId,
  label,
  asMenuItem = false,
  open: controlledOpen,
  onOpenChange,
}: {
  targetType: ReportTarget;
  targetId: string;
  label: string;
  asMenuItem?: boolean;
  /** Controlled mode: the dialog is opened by a menu instead of by its own button. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const controlled = controlledOpen !== undefined;
  const { t } = useI18n();
  const toast = useToast();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlled ? Boolean(controlledOpen) : uncontrolledOpen;
  const setOpen = (value: boolean) => {
    if (!controlled) setUncontrolledOpen(value);
    onOpenChange?.(value);
  };
  const [reason, setReason] = useState<ReportReason>('spam');
  const [details, setDetails] = useState('');

  const report = useMutation({
    mutationFn: () => api.reports.create({ target_type: targetType, target_id: targetId, reason, details: details || null }),
    onSuccess: () => {
      setOpen(false);
      setDetails('');
      toast.push(t('reports.sent'), 'success');
    },
    onError: (error) => toast.push(errorMessage(error, t, 'reports.error'), 'error'),
  });

  return (
    <>
      {controlled ? null : (
      <button
        type="button"
        role={asMenuItem ? 'menuitem' : undefined}
        className={
          asMenuItem
            ? 'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-sm hover:bg-surface-2'
            : 'rounded-lg px-2 py-1 text-[11px] text-muted hover:bg-surface-2'
        }
        onClick={() => setOpen(true)}
        aria-label={t('reports.reportLabel', { target: label })}
      >
        <Flag className={asMenuItem ? 'h-4 w-4' : 'inline h-3.5 w-3.5 align-[-2px]'} /> {t('reports.report')}
      </button>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title={t('reports.title')}>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            report.mutate();
          }}
        >
          <p className="text-sm text-muted">{t('reports.hint')}</p>
          <label className="block text-xs font-semibold text-muted">
            {t('reports.reason')}
            <select className="input mt-1" value={reason} onChange={(event) => setReason(event.target.value as ReportReason)}>
              {REASONS.map((value) => (
                <option key={value} value={value}>
                  {t(`reports.reasons.${value}` as const)}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-semibold text-muted">
            {t('reports.details')}
            <textarea
              className="input mt-1 min-h-[80px]"
              value={details}
              onChange={(event) => setDetails(event.target.value)}
              maxLength={2000}
              dir="auto"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" size="sm" loading={report.isPending}>
              {t('reports.submit')}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
