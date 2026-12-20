import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Activity, BarChart3, Database, Flag, HardDrive, Mail, Settings2, ShieldAlert } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import type { EmailSettingsInput, EmailTestResult } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { formatBytes } from '@/lib/utils';
import { useI18n } from '@/i18n';

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border bg-surface p-3">
      <p className="text-[11px] uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 text-xl font-bold">{value}</p>
    </div>
  );
}

/**
 * A fourteen-day bar chart drawn from the analytics endpoint.
 *
 * No chart library: the series is small, and an SVG of real numbers keeps the bundle
 * honest. An empty day is a zero-height bar, not a gap.
 */
function SignupChart({ points }: { points: { day: string; users: number; posts: number }[] }) {
  const { t } = useI18n();
  const max = Math.max(1, ...points.map((point) => Math.max(point.users, point.posts)));
  const width = 100;
  const slot = width / Math.max(1, points.length);
  return (
    <div className="mt-3">
      <svg viewBox={`0 0 ${width} 34`} className="h-32 w-full" role="img" aria-label={t('admin.chartLabel')}>
        {points.map((point, index) => {
          const usersHeight = (point.users / max) * 30;
          const postsHeight = (point.posts / max) * 30;
          return (
            <g key={point.day}>
              <rect
                x={index * slot + slot * 0.15}
                y={32 - usersHeight}
                width={slot * 0.32}
                height={usersHeight}
                rx={0.6}
                fill="var(--primary)"
              />
              <rect
                x={index * slot + slot * 0.52}
                y={32 - postsHeight}
                width={slot * 0.32}
                height={postsHeight}
                rx={0.6}
                fill="#ff7a2f"
              />
            </g>
          );
        })}
      </svg>
      <div className="flex items-center gap-4 text-[11px] text-muted">
        <span className="flex items-center gap-1">
          <span className="inline-block h-2 w-2 rounded-sm" style={{ background: 'var(--primary)' }} />
          {t('admin.newAccounts')}
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-2 w-2 rounded-sm bg-[#ff7a2f]" />
          {t('admin.posts')}
        </span>
        <span className="ms-auto">
          {points[0]?.day} → {points[points.length - 1]?.day}
        </span>
      </div>
    </div>
  );
}

export function AdminOverview() {
  const { t, formatNumber } = useI18n();
  const overview = useQuery({ queryKey: ['admin-overview'], queryFn: () => api.admin.overview() });
  const analytics = useQuery({ queryKey: ['admin-analytics'], queryFn: () => api.admin.analytics(14) });

  if (overview.isLoading) return <Skeleton className="h-40 w-full" />;
  if (!overview.data) return <EmptyState title={t('common.error')} />;
  const data = overview.data;

  return (
    <div className="space-y-4">
      <section className="card p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Activity className="h-4 w-4" />
          {t('admin.growth')}
        </h2>
        {analytics.data ? (
          <SignupChart points={analytics.data.points} />
        ) : (
          <Skeleton className="mt-3 h-32 w-full" />
        )}
      </section>

      <section className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t('admin.totalUsers')} value={formatNumber(data.total_users)} />
        <Stat label={t('admin.activeUsers')} value={formatNumber(data.active_users_30d)} />
        <Stat label={t('admin.activeToday')} value={formatNumber(data.active_users_24h)} />
        <Stat label={t('admin.newToday')} value={formatNumber(data.new_users_24h)} />
        <Stat label={t('admin.posts')} value={formatNumber(data.total_posts)} />
        <Stat label={t('admin.comments')} value={formatNumber(data.total_comments)} />
        <Stat label={t('admin.groups')} value={formatNumber(data.total_groups)} />
        <Stat label={t('admin.pages')} value={formatNumber(data.total_pages)} />
        <Stat label={t('admin.messages')} value={formatNumber(data.total_messages)} />
        <Stat label={t('admin.reels')} value={formatNumber(data.total_reels)} />
        <Stat label={t('admin.stories')} value={formatNumber(data.total_stories)} />
        <Stat label={t('admin.storage')} value={formatBytes(data.media_storage_bytes)} />
      </section>

      <section className="grid gap-2 sm:grid-cols-3">
        <Link to="/moderation" className="card flex items-center gap-3 p-4 hover:bg-surface-2">
          <Flag className="h-5 w-5 text-[color:var(--primary-text)]" />
          <span>
            <span className="block text-sm font-semibold">{t('admin.openReports')}</span>
            <span className="text-xs text-muted">
              {data.reports_open} / {data.reports_total}
            </span>
          </span>
        </Link>
        <div className="card flex items-center gap-3 p-4">
          <ShieldAlert className="h-5 w-5 text-[color:var(--primary-text)]" />
          <span>
            <span className="block text-sm font-semibold">{t('admin.suspendedUsers')}</span>
            <span className="text-xs text-muted">
              {data.suspended_users} · {data.banned_users} {t('admin.banned')}
            </span>
          </span>
        </div>
        <div className="card flex items-center gap-3 p-4">
          <HardDrive className="h-5 w-5 text-[color:var(--primary-text)]" />
          <span>
            <span className="block text-sm font-semibold">{t('admin.mediaFiles')}</span>
            <span className="text-xs text-muted">{formatNumber(data.media_files)}</span>
          </span>
        </div>
      </section>
    </div>
  );
}

export function ModerationHistory() {
  const { t, formatDateTime } = useI18n();
  const history = useQuery({ queryKey: ['admin-moderation'], queryFn: () => api.admin.moderationHistory(30, 0) });

  if (history.isLoading) return <Skeleton className="h-32 w-full" />;
  if (!history.data || history.data.items.length === 0) {
    return <EmptyState title={t('admin.noModeration')} body={t('admin.noModerationBody')} />;
  }
  return (
    <section className="card p-5">
      <h2 className="text-sm font-semibold">{t('admin.moderationHistory')}</h2>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-start text-xs">
          <thead className="text-muted">
            <tr>
              <th className="py-1 text-start font-medium">{t('admin.action')}</th>
              <th className="py-1 text-start font-medium">{t('admin.moderator')}</th>
              <th className="py-1 text-start font-medium">{t('admin.target')}</th>
              <th className="py-1 text-start font-medium">{t('admin.note')}</th>
              <th className="py-1 text-start font-medium">{t('admin.when')}</th>
            </tr>
          </thead>
          <tbody>
            {history.data.items.map((entry) => (
              <tr key={entry.id} className="border-t">
                <td className="py-1.5 font-mono">{entry.action}</td>
                <td className="py-1.5 text-muted">{entry.moderator_username ?? '—'}</td>
                <td className="py-1.5 text-muted">
                  {entry.target_type} · {entry.target_id.slice(0, 8)}
                </td>
                <td className="py-1.5 text-muted">{entry.note ?? '—'}</td>
                <td className="py-1.5 text-muted">{formatDateTime(entry.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/**
 * The settings the dashboard knows how to name in the user's language.
 *
 * The API returns a label and a help line per setting, written in English by the backend.
 * Anything listed here is shown in the interface language instead; a key this map does not
 * know keeps the server's own words, so a new setting appears immediately and only its
 * translation is missing.
 */
const SETTING_TEXT: Record<string, { label: string; help: string }> = {
  registration_open: { label: 'admin.settingRegistrationOpen', help: 'admin.settingRegistrationOpenHelp' },
  media_max_upload_mb: { label: 'admin.settingMediaMaxUploadMb', help: 'admin.settingMediaMaxUploadMbHelp' },
  media_max_video_mb: { label: 'admin.settingMediaMaxVideoMb', help: 'admin.settingMediaMaxVideoMbHelp' },
};

export function PlatformSettings() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: ['admin-settings'], queryFn: () => api.admin.settings() });
  const [draft, setDraft] = useState<Record<string, boolean | number>>({});

  const save = useMutation({
    mutationFn: () => api.admin.saveSettings(draft),
    onSuccess: () => {
      setDraft({});
      toast.push(t('admin.settingsSaved'), 'success');
      void queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
    },
    onError: (error) => toast.push(error instanceof ApiError ? error.message : t('common.error'), 'error'),
  });

  if (settings.isLoading) return <Skeleton className="h-32 w-full" />;
  const items = settings.data?.items ?? [];
  const pending = Object.keys(draft).length;

  return (
    <section className="card space-y-3 p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Settings2 className="h-4 w-4" />
        {t('admin.platformSettings')}
      </h2>
      <p className="text-xs text-muted">{t('admin.settingsHint')}</p>
      <ul className="space-y-3">
        {items.map((item) => {
          const text = SETTING_TEXT[item.key];
          return (
          <li key={item.key} className="rounded-xl border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-sm font-semibold" htmlFor={`setting-${item.key}`}>
                {text ? t(text.label) : item.label}
              </label>
              {item.kind === 'bool' ? (
                <input
                  id={`setting-${item.key}`}
                  type="checkbox"
                  className="h-5 w-5"
                  checked={Boolean(draft[item.key] ?? item.value)}
                  onChange={(event) => setDraft((current) => ({ ...current, [item.key]: event.target.checked }))}
                />
              ) : (
                <input
                  id={`setting-${item.key}`}
                  type="number"
                  className="input w-24 py-1 text-sm"
                  min={item.min ?? undefined}
                  max={item.max ?? undefined}
                  value={Number(draft[item.key] ?? item.value)}
                  onChange={(event) => setDraft((current) => ({ ...current, [item.key]: Number(event.target.value) }))}
                />
              )}
            </div>
            <p className="mt-1 text-xs text-muted">{text ? t(text.help) : item.help}</p>
          </li>
          );
        })}
      </ul>
      <div className="flex justify-end">
        <Button size="sm" loading={save.isPending} disabled={pending === 0} onClick={() => save.mutate()}>
          {t('common.save')}
        </Button>
      </div>
    </section>
  );
}

type EmailDraft = {
  host?: string;
  port?: string;
  username?: string;
  password?: string;
  encryption?: 'starttls' | 'ssl' | 'none';
  from_name?: string;
  from_address?: string;
};

/**
 * The mail transport, set from the dashboard.
 *
 * The password is never sent back by the API, so the field starts empty with a hint that a
 * stored one is kept; saving without typing keeps it. "Send test email" asks the server to
 * try a real delivery now and shows its own words when it fails.
 */
export function EmailSettings() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: ['admin-email-settings'], queryFn: () => api.admin.emailSettings() });
  const [draft, setDraft] = useState<EmailDraft>({});
  const [recipient, setRecipient] = useState('');
  const [result, setResult] = useState<EmailTestResult | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () => {
      const payload: EmailSettingsInput = {};
      if (draft.host !== undefined) payload.host = draft.host;
      if (draft.port !== undefined && draft.port !== '') payload.port = Number(draft.port);
      if (draft.username !== undefined) payload.username = draft.username;
      if (draft.password) payload.password = draft.password;
      if (draft.encryption) payload.encryption = draft.encryption;
      if (draft.from_name !== undefined) payload.from_name = draft.from_name;
      if (draft.from_address !== undefined) payload.from_address = draft.from_address;
      return api.admin.saveEmailSettings(payload);
    },
    onSuccess: () => {
      setDraft({});
      setResult(null);
      setTestError(null);
      toast.push(t('admin.emailSaved'), 'success');
      void queryClient.invalidateQueries({ queryKey: ['admin-email-settings'] });
    },
    onError: (error) => toast.push(error instanceof ApiError ? error.message : t('common.error'), 'error'),
  });

  const test = useMutation({
    mutationFn: () => api.admin.testEmail(recipient.trim() || undefined),
    onSuccess: (data) => {
      setTestError(null);
      setResult(data);
    },
    onError: (error) => {
      setResult(null);
      setTestError(error instanceof ApiError ? error.message : t('common.error'));
    },
  });

  if (settings.isLoading) return <Skeleton className="h-40 w-full" />;
  const data = settings.data;
  if (!data) return <EmptyState title={t('common.error')} />;
  const pending = Object.keys(draft).length;

  const sourceLabel =
    data.source === 'dashboard'
      ? t('admin.emailSourceDashboard')
      : data.source === 'environment'
        ? t('admin.emailSourceEnvironment')
        : t('admin.emailSourceConsole');

  return (
    <section className="card space-y-3 p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Mail className="h-4 w-4" />
        {t('admin.emailTitle')}
      </h2>
      <p className="text-xs text-muted">{t('admin.emailHint')}</p>
      <p className="text-xs font-semibold" role="status">
        {sourceLabel}
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-semibold">
          {t('admin.emailHost')}
          <input
            className="input mt-1 w-full py-1 text-sm"
            value={draft.host ?? data.host}
            onChange={(event) => setDraft((current) => ({ ...current, host: event.target.value }))}
            placeholder="smtp.example.com"
          />
        </label>
        <label className="text-xs font-semibold">
          {t('admin.emailPort')}
          <input
            type="number"
            min={1}
            max={65535}
            className="input mt-1 w-full py-1 text-sm"
            value={draft.port ?? String(data.port)}
            onChange={(event) => setDraft((current) => ({ ...current, port: event.target.value }))}
          />
        </label>
        <label className="text-xs font-semibold">
          {t('admin.emailUsername')}
          <input
            className="input mt-1 w-full py-1 text-sm"
            value={draft.username ?? data.username}
            onChange={(event) => setDraft((current) => ({ ...current, username: event.target.value }))}
            autoComplete="off"
          />
        </label>
        <label className="text-xs font-semibold">
          {t('admin.emailPassword')}
          <input
            type="password"
            className="input mt-1 w-full py-1 text-sm"
            value={draft.password ?? ''}
            onChange={(event) => setDraft((current) => ({ ...current, password: event.target.value }))}
            placeholder={data.password_set ? t('admin.emailPasswordStored') : t('admin.emailPasswordEmpty')}
            autoComplete="new-password"
          />
        </label>
        <label className="text-xs font-semibold">
          {t('admin.emailEncryption')}
          <select
            className="input mt-1 w-full py-1 text-sm"
            value={draft.encryption ?? data.encryption}
            onChange={(event) =>
              setDraft((current) => ({ ...current, encryption: event.target.value as EmailDraft['encryption'] }))
            }
          >
            <option value="starttls">{t('admin.emailEncryptionStarttls')}</option>
            <option value="ssl">{t('admin.emailEncryptionSsl')}</option>
            <option value="none">{t('admin.emailEncryptionNone')}</option>
          </select>
        </label>
        <label className="text-xs font-semibold">
          {t('admin.emailFromName')}
          <input
            className="input mt-1 w-full py-1 text-sm"
            value={draft.from_name ?? data.from_name}
            onChange={(event) => setDraft((current) => ({ ...current, from_name: event.target.value }))}
          />
        </label>
        <label className="text-xs font-semibold sm:col-span-2">
          {t('admin.emailFromAddress')}
          <input
            type="email"
            className="input mt-1 w-full py-1 text-sm"
            value={draft.from_address ?? data.from_address}
            onChange={(event) => setDraft((current) => ({ ...current, from_address: event.target.value }))}
            placeholder="no-reply@example.com"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted">
          {data.password_set ? t('admin.emailPasswordSet') : t('admin.emailPasswordMissing')}
        </span>
        <Button size="sm" loading={save.isPending} disabled={pending === 0} onClick={() => save.mutate()}>
          {t('common.save')}
        </Button>
      </div>

      <div className="rounded-xl border p-3">
        <p className="text-xs font-semibold">{t('admin.emailTest')}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            type="email"
            className="input min-w-48 flex-1 py-1 text-sm"
            value={recipient}
            onChange={(event) => setRecipient(event.target.value)}
            placeholder={t('admin.emailTestPlaceholder')}
            aria-label={t('admin.emailTestTo')}
          />
          <Button size="sm" variant="secondary" loading={test.isPending} onClick={() => test.mutate()}>
            {t('admin.emailTest')}
          </Button>
        </div>
        {result ? (
          <p
            className={`mt-2 text-xs ${result.ok ? 'text-[color:var(--success,#16a34a)]' : 'text-[color:var(--danger,#dc2626)]'}`}
            role="status"
          >
            {result.ok ? t('admin.emailTestOk') : t('admin.emailTestFailed')}: {result.detail}
            {result.error ? `. ${result.error}` : ''}
          </p>
        ) : null}
        {testError ? (
          <p className="mt-2 text-xs text-[color:var(--danger,#dc2626)]" role="status">
            {testError}
          </p>
        ) : null}
      </div>
    </section>
  );
}

export function SystemPanel() {
  const { t, formatNumber } = useI18n();
  const health = useQuery({ queryKey: ['admin-health'], queryFn: () => api.admin.health() });
  const jobs = useQuery({ queryKey: ['admin-jobs'], queryFn: () => api.admin.jobs() });

  return (
    <div className="space-y-4">
      <section className="card p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Database className="h-4 w-4" />
          {t('admin.health')}
        </h2>
        {health.data ? (
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted">{t('admin.status')}</dt>
              <dd className="font-semibold">{health.data.status}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">{t('admin.database')}</dt>
              <dd className="font-semibold">{health.data.database}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">{t('admin.uptime')}</dt>
              <dd className="font-semibold">{Math.floor(health.data.uptime_seconds / 60)}m</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">{t('admin.migration')}</dt>
              <dd className="font-mono text-xs">{health.data.migrations}</dd>
            </div>
          </dl>
        ) : (
          <Skeleton className="mt-3 h-20 w-full" />
        )}
      </section>

      <section className="card p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Mail className="h-4 w-4" />
          {t('admin.jobs')}
        </h2>
        {jobs.data ? (
          <>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <Stat label={t('admin.emailPending')} value={formatNumber(jobs.data.email_pending)} />
              <Stat label={t('admin.emailSent')} value={formatNumber(jobs.data.email_sent)} />
              <Stat label={t('admin.emailFailed')} value={formatNumber(jobs.data.email_failed)} />
            </div>
            <ul className="mt-3 space-y-1 text-xs">
              {jobs.data.recent.map((row) => (
                <li key={row.id} className="flex items-center justify-between gap-2 border-t py-1">
                  <span className="truncate text-muted">{row.subject}</span>
                  <span className="shrink-0 text-muted">
                    {row.error ? row.error.slice(0, 40) : row.sent_at ? t('admin.emailSent') : t('admin.emailPending')}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <Skeleton className="mt-3 h-20 w-full" />
        )}
      </section>
    </div>
  );
}

export function AdminTabs({
  tab,
  onChange,
}: {
  tab: string;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const tabs: { value: string; label: string; icon: React.ReactNode }[] = [
    { value: 'overview', label: t('admin.overview'), icon: <BarChart3 className="h-4 w-4" /> },
    { value: 'users', label: t('admin.users'), icon: <Activity className="h-4 w-4" /> },
    { value: 'moderation', label: t('admin.moderationHistory'), icon: <Flag className="h-4 w-4" /> },
    { value: 'settings', label: t('admin.platformSettings'), icon: <Settings2 className="h-4 w-4" /> },
    { value: 'system', label: t('admin.health'), icon: <Database className="h-4 w-4" /> },
  ];
  return (
    <div className="flex flex-wrap gap-1">
      {tabs.map((item) => (
        <button
          key={item.value}
          type="button"
          className={`btn btn-sm ${tab === item.value ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => onChange(item.value)}
        >
          {item.icon}
          {item.label}
        </button>
      ))}
    </div>
  );
}
