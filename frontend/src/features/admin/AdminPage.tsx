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
  ModerationHistory,
  PlatformSettings,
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

  const stats = useQuery({ queryKey: ['admin-stats'], queryFn: () => api.admin.stats() });
  const users = useQuery({
    queryKey: ['admin-users', query, status],
    queryFn: () => api.admin.users({ q: query || undefined, status: status || undefined, limit: 20 }),
  });
  const logs = useQuery({ queryKey: ['admin-audit'], queryFn: () => api.admin.auditLogs(15, 0) });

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
    </div>
  );
}
