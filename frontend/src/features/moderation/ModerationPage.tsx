import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Printer, ShieldCheck } from 'lucide-react';
import { api } from '@/lib/api';
import type { Report, ReportStatus } from '@/lib/types';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/core';
import { useI18n } from '@/i18n';

const FILTERS: (ReportStatus | 'all')[] = ['open', 'reviewing', 'resolved', 'dismissed', 'all'];

/**
 * The moderation queue.
 *
 * Every entry shows what the reporter said and, when the moderator may see the target, its
 * current text; otherwise the stored excerpt is what remains. Closing a report offers the
 * three real outcomes: dismiss, take the content down, or suspend the author.
 */
export function ModerationPage() {
  const { t, formatDateTime } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<ReportStatus | 'all'>('open');
  const [note, setNote] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);

  const queue = useQuery({
    queryKey: ['moderation', filter],
    queryFn: () => api.moderation.queue({ status: filter === 'all' ? undefined : filter }),
  });
  const summary = useQuery({ queryKey: ['moderation-summary'], queryFn: () => api.moderation.summary() });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['moderation'] });
    void queryClient.invalidateQueries({ queryKey: ['moderation-summary'] });
    setNote('');
    setActiveId(null);
  };

  const review = useMutation({
    mutationFn: (id: string) => api.moderation.review(id),
    onSuccess: refresh,
    onError: (error) => toast.push(errorMessage(error, t, 'reports.error'), 'error'),
  });

  const resolve = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'none' | 'remove_content' | 'suspend_user' }) =>
      api.moderation.resolve(id, { action, note: note || null }),
    onSuccess: (_report, variables) => {
      toast.push(
        variables.action === 'none'
          ? t('reports.dismissed')
          : variables.action === 'remove_content'
            ? t('reports.removed')
            : t('reports.suspended'),
        'success',
      );
      refresh();
    },
    onError: (error) => toast.push(errorMessage(error, t, 'reports.error'), 'error'),
  });

  function actions(report: Report) {
    const closed = report.status === 'resolved' || report.status === 'dismissed';
    if (closed) return <p className="text-xs text-muted">{report.resolution_note ?? t('reports.closed')}</p>;
    return (
      <div className="space-y-2">
        <textarea
          className="input min-h-[60px] text-xs"
          placeholder={t('reports.note')}
          value={activeId === report.id ? note : ''}
          onChange={(event) => {
            setActiveId(report.id);
            setNote(event.target.value);
          }}
          maxLength={2000}
          dir="auto"
        />
        <div className="flex flex-wrap gap-2">
          {report.status === 'open' ? (
            <Button size="sm" variant="secondary" onClick={() => review.mutate(report.id)} loading={review.isPending}>
              {t('reports.review')}
            </Button>
          ) : null}
          <Button size="sm" variant="secondary" onClick={() => resolve.mutate({ id: report.id, action: 'none' })}>
            {t('reports.dismiss')}
          </Button>
          <Button size="sm" onClick={() => resolve.mutate({ id: report.id, action: 'remove_content' })}>
            {t('reports.remove')}
          </Button>
          <Button
            size="sm"
            variant="danger"
            onClick={() => resolve.mutate({ id: report.id, action: 'suspend_user' })}
          >
            {t('reports.suspend')}
          </Button>
          <Link
            to={`/moderation/${report.id}/case-file`}
            className="btn btn-ghost btn-sm inline-flex items-center gap-1.5"
          >
            <Printer className="h-4 w-4" aria-hidden />
            {t('caseFile.title')}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <header>
        <h1 className="flex items-center gap-2 text-xl font-bold">
          <ShieldCheck className="h-5 w-5" />
          {t('reports.queue')}
        </h1>
        <p className="mt-1 text-sm text-muted">
          {t('reports.queueHint')}
          {summary.data ? ` · ${t('reports.openCount', { count: summary.data.open_total })}` : ''}
        </p>
      </header>

      <div className="flex flex-wrap gap-1">
        {FILTERS.map((value) => (
          <button
            key={value}
            type="button"
            className={`btn btn-sm ${filter === value ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setFilter(value)}
          >
            {t(`reports.status.${value}` as const)}
          </button>
        ))}
      </div>

      {queue.isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : (queue.data?.items.length ?? 0) === 0 ? (
        <EmptyState title={t('reports.empty')} body={t('reports.emptyBody')} />
      ) : (
        <ul className="space-y-3">
          {queue.data!.items.map((report) => (
            <li key={report.id} className="card space-y-2 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Avatar src={report.reporter?.avatar_url ?? null} name={report.reporter?.display_name ?? '?'} size="sm" />
                  <div>
                    <p className="text-sm font-semibold">
                      {report.reporter?.display_name ?? t('reports.unknownReporter')}{' '}
                      <span className="text-xs font-normal text-muted"><bdi className="handle">@{report.reporter?.username}</bdi></span>
                    </p>
                    <p className="text-[11px] text-muted">
                      {t(`reports.reasons.${report.reason}` as const)} · {report.target_type} ·{' '}
                      {formatDateTime(report.created_at)}
                    </p>
                  </div>
                </div>
                <span className="rounded-full border px-2 py-0.5 text-[11px] font-semibold text-muted">
                  {t(`reports.status.${report.status}` as const)}
                </span>
              </div>

              {report.details ? (
                <p className="text-sm" dir="auto">
                  “{report.details}”
                </p>
              ) : null}

              <div className="rounded-xl border bg-surface-2 p-2 text-xs">
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
                  {report.target_state === 'visible' ? t('reports.target') : t('reports.targetGone')}
                </p>
                <p className="line-clamp-4" dir="auto">
                  {report.target_state === 'visible' ? report.target_text : report.excerpt}
                </p>
              </div>

              {actions(report)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
