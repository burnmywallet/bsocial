import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, ShieldCheck, UserCheck, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { errorMessage } from '@/core';
import { useI18n } from '@/i18n';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { formatBytes } from '@/lib/utils';
import type { AdminUser } from '@/lib/types';
import {
  AdminOverview,
  AdminTabs,
  EmailSettings,
  ContainersPanel,
  ContentPanel,
  ModerationHistory,
  PlatformSettings,
  ReportsPanel,
  Stat,
  TitlesPanel,
  SystemPanel,
  TrendPanel,
} from './AdminDashboard';

export function AdminPage() {
  const { t, formatDateTime, formatNumber } = useI18n();
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [term, setTerm] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [target, setTarget] = useState<{ user: AdminUser; action: 'suspend' | 'ban' } | null>(null);
  const [reason, setReason] = useState('');
  const [days, setDays] = useState('');
  const [tab, setTab] = useState('overview');
  const [detailId, setDetailId] = useState<string | null>(null);

  const stats = useQuery({ queryKey: ['admin-stats'], queryFn: () => api.admin.stats() });
  const users = useQuery({
    queryKey: ['admin-users', query, status],
    queryFn: () => api.admin.users({ q: query || undefined, status: status || undefined, limit: 20 }),
  });
  const logs = useQuery({ queryKey: ['admin-audit'], queryFn: () => api.admin.auditLogs(15, 0) });
  const detail = useQuery({
    queryKey: ['admin-user', detailId],
    queryFn: () => api.admin.userDetail(detailId as string),
    enabled: detailId !== null,
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    await queryClient.invalidateQueries({ queryKey: ['admin-stats'] });
    await queryClient.invalidateQueries({ queryKey: ['admin-audit'] });
  };

  const moderate = useMutation({
    mutationFn: async () => {
      if (!target) return;
      if (target.action === 'suspend') {
        return api.admin.suspend(target.user.id, reason, days ? Number(days) : undefined);
      }
      return api.admin.ban(target.user.id, reason);
    },
    onSuccess: async () => {
      setTarget(null);
      setReason('');
      setDays('');
      await refresh();
      push(t('common.confirm'), 'success');
    },
    onError: (error) => push(errorMessage(error, t, 'common.error'), 'error'),
  });

  const reinstate = useMutation({
    mutationFn: (id: string) => api.admin.reinstate(id),
    onSuccess: refresh,
    onError: (error) => push(errorMessage(error, t, 'common.error'), 'error'),
  });

  const cards = [
    { label: t('admin.totalUsers'), value: stats.data?.total_users ?? 0, icon: <Users className="h-4 w-4" /> },
    { label: t('admin.activeUsers'), value: stats.data?.active_users_30d ?? 0, icon: <UserCheck className="h-4 w-4" /> },
    { label: t('admin.newUsers'), value: stats.data?.new_users_7d ?? 0, icon: <ShieldCheck className="h-4 w-4" /> },
    { label: t('admin.verifiedUsers'), value: stats.data?.verified_users ?? 0, icon: <ShieldCheck className="h-4 w-4" /> },
  ];

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold">{t('admin.title')}</h1>
        <p className="mt-1 text-sm text-muted">{t('admin.subtitle')}</p>
      </header>

      <AdminTabs tab={tab} onChange={setTab} />

      {tab === 'overview' ? <AdminOverview onOpenTrend={() => setTab('trend')} /> : null}
      {tab === 'trend' ? <TrendPanel /> : null}
      {tab === 'content' ? <ContentPanel /> : null}
      {tab === 'reports' ? <ReportsPanel /> : null}
      {tab === 'containers' ? <ContainersPanel /> : null}
      {tab === 'titles' ? <TitlesPanel /> : null}
      {tab === 'moderation' ? <ModerationHistory /> : null}
            {tab === 'settings' ? (
        <div className="space-y-4">
          <PlatformSettings />
          <EmailSettings />
        </div>
      ) : null}
      {tab === 'system' ? <SystemPanel /> : null}

      {tab === 'users' ? (
      <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => (
          <div key={card.label} className="card p-4">
            <div className="flex items-center gap-2 text-muted">
              {card.icon}
              <span className="text-xs">{card.label}</span>
            </div>
            <p className="mt-2 text-2xl font-semibold">
              {stats.isLoading ? <Skeleton className="h-6 w-12" /> : formatNumber(card.value)}
            </p>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted">
        {t('admin.storage')}: {formatBytes(stats.data?.media_storage_bytes ?? 0)} · {t('admin.suspendedUsers')}:{' '}
        {formatNumber(stats.data?.suspended_users ?? 0)}
      </p>

      <section className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{t('admin.users')}</h2>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setQuery(term.trim());
            }}
          >
            <input
              className="input max-w-[16rem]"
              placeholder={t('admin.searchPlaceholder')}
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              aria-label={t('common.search')}
            />
            <select className="input max-w-[10rem]" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">{t('admin.status')}: —</option>
              <option value="active">active</option>
              <option value="suspended">suspended</option>
              <option value="banned">banned</option>
              <option value="deactivated">deactivated</option>
            </select>
            <Button size="sm" type="submit">
              {t('common.search')}
            </Button>
          </form>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="text-muted">
              <tr>
                <th className="py-2 text-start font-medium">{t('auth.usernameLabel')}</th>
                <th className="py-2 text-start font-medium">{t('common.email')}</th>
                <th className="py-2 text-start font-medium">{t('admin.status')}</th>
                <th className="py-2 text-start font-medium">{t('admin.lastLogin')}</th>
                <th className="py-2 text-start font-medium">{t('admin.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {users.isLoading ? (
                <tr>
                  <td colSpan={5} className="py-4">
                    <Skeleton className="h-6 w-full" />
                  </td>
                </tr>
              ) : null}
              {users.data?.items.map((row) => (
                <tr key={row.id} className="border-t">
                  <td className="py-2">
                    <span className="font-medium"><bdi className="handle">@{row.username}</bdi></span>
                    <span className="block text-muted">{row.display_name}</span>
                  </td>
                  <td className="py-2 text-muted">{row.email}</td>
                  <td className="py-2">
                    <Badge
                      tone={row.status === 'active' ? 'success' : row.status === 'banned' ? 'danger' : 'accent'}
                    >
                      {row.status}
                    </Badge>
                  </td>
                  <td className="py-2 text-muted">{row.last_login_at ? formatDateTime(row.last_login_at) : '—'}</td>
                  <td className="py-2">
                    <div className="flex flex-wrap gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => setDetailId(row.id)}>
                        {t('admin.details')}
                      </Button>
                      {row.status === 'active' ? (
                        <>
                          <Button size="sm" variant="ghost" onClick={() => setTarget({ user: row, action: 'suspend' })}>
                            {t('admin.suspend')}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setTarget({ user: row, action: 'ban' })}>
                            <Ban className="h-3.5 w-3.5" />
                            {t('admin.ban')}
                          </Button>
                        </>
                      ) : (
                        <Button size="sm" variant="secondary" onClick={() => reinstate.mutate(row.id)}>
                          {t('admin.reinstate')}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {users.data && users.data.items.length === 0 ? (
            <p className="py-4 text-xs text-muted">{t('admin.empty')}</p>
          ) : null}
        </div>
      </section>

      <section className="card p-5">
        <h2 className="text-sm font-semibold">{t('admin.auditLogs')}</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="text-muted">
              <tr>
                <th className="py-1 text-start font-medium">{t('admin.action')}</th>
                <th className="py-1 text-start font-medium">{t('admin.target')}</th>
                <th className="py-1 text-start font-medium">{t('admin.when')}</th>
              </tr>
            </thead>
            <tbody>
              {logs.data?.items.map((entry) => (
                <tr key={entry.id} className="border-t">
                  <td className="py-1.5 font-mono">{entry.action}</td>
                  <td className="py-1.5 text-muted">
                    {entry.target_type ?? '—'} {entry.target_id ? `· ${entry.target_id.slice(0, 8)}` : ''}
                  </td>
                  <td className="py-1.5 text-muted">{formatDateTime(entry.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      </>
      ) : null}

      <Modal
        open={target !== null}
        title={target?.action === 'ban' ? t('admin.banTitle') : t('admin.suspendTitle')}
        onClose={() => setTarget(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" disabled={reason.trim().length < 3} loading={moderate.isPending} onClick={() => moderate.mutate()}>
              {t('common.confirm')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm">
            <bdi className="handle">@{target?.user.username}</bdi> · {target?.user.email}
          </p>
          <Input label={t('admin.reason')} value={reason} onChange={(event) => setReason(event.target.value)} />
          {target?.action === 'suspend' ? (
            <Input
              label={t('admin.days')}
              type="number"
              min={1}
              value={days}
              onChange={(event) => setDays(event.target.value)}
            />
          ) : null}
        </div>
      </Modal>
      <Modal
        open={detailId !== null}
        title={t('admin.userDetail')}
        onClose={() => setDetailId(null)}
        footer={
          <Button variant="secondary" onClick={() => setDetailId(null)}>
            {t('common.close')}
          </Button>
        }
      >
        {detail.isLoading || !detail.data ? (
          <Skeleton className="h-40 w-full" />
        ) : (
          <div className="space-y-3 text-xs">
            <div>
              <p className="text-sm font-semibold">
                <bdi className="handle">@{detail.data.username}</bdi> · {detail.data.display_name}
              </p>
              <p className="text-muted">{detail.data.email}</p>
              <p className="mt-1 flex flex-wrap items-center gap-2">
                <Badge tone={detail.data.status === 'active' ? 'success' : 'danger'}>{detail.data.status}</Badge>
                <Badge tone="accent">{detail.data.role}</Badge>
                <span className="text-muted">
                  {detail.data.has_password ? t('admin.hasPassword') : t('admin.noPassword')}
                </span>
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat label={t('admin.userPosts')} value={formatNumber(detail.data.posts)} />
              <Stat label={t('admin.userComments')} value={formatNumber(detail.data.comments)} />
              <Stat label={t('admin.reactionsGiven')} value={formatNumber(detail.data.reactions_given)} />
              <Stat label={t('admin.activeSessions')} value={formatNumber(detail.data.active_sessions)} />
              <Stat label={t('admin.reportsAgainst')} value={formatNumber(detail.data.reports_against)} />
              <Stat label={t('admin.reportsFiled')} value={formatNumber(detail.data.reports_filed)} />
              <Stat label={t('admin.joinedOn')} value={formatDateTime(detail.data.created_at)} />
              <Stat
                label={t('admin.lastLogin')}
                value={detail.data.last_login_at ? formatDateTime(detail.data.last_login_at) : '—'}
              />
            </div>

            <div>
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                {t('admin.signInHistory')}
              </h3>
              {detail.data.recent_logins.length === 0 ? (
                <p className="mt-1 text-muted">{t('admin.noHistory')}</p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {detail.data.recent_logins.map((row, index) => (
                    <li key={index} className="flex items-center gap-2">
                      <Badge tone={row.success ? 'success' : 'danger'}>{row.method}</Badge>
                      <span className="text-muted">{row.ip_address ?? '—'}</span>
                      <span className="ms-auto text-muted">{formatDateTime(row.created_at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                {t('admin.moderationOnAccount')}
              </h3>
              {detail.data.recent_actions.length === 0 ? (
                <p className="mt-1 text-muted">{t('admin.noHistory')}</p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {detail.data.recent_actions.map((row) => (
                    <li key={row.id} className="flex items-center gap-2">
                      <Badge tone="accent">{row.action}</Badge>
                      <span className="text-muted">{row.note ?? '—'}</span>
                      <span className="ms-auto text-muted">{formatDateTime(row.created_at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
