import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Activity, Award, BarChart3, Database, FileText, Flag, Flame, HardDrive, Layers, Mail, Settings2, ShieldAlert } from 'lucide-react';
import { api } from '@/lib/api';
import type { EmailSettingsInput, EmailTestResult } from '@/lib/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { formatBytes } from '@/lib/utils';
import { errorMessage } from '@/core';
import { useI18n } from '@/i18n';

export function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border bg-surface p-3">
      <p className="text-[11px] uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 text-xl font-bold">{value}</p>
    </div>
  );
}

type SeriesKey = 'users' | 'posts' | 'comments' | 'reactions' | 'reports';

const SERIES: { key: SeriesKey; label: string; color: string }[] = [
  { key: 'users', label: 'admin.newAccounts', color: 'var(--primary)' },
  { key: 'posts', label: 'admin.posts', color: '#ff7a2f' },
  { key: 'comments', label: 'admin.comments', color: '#22d3ee' },
  { key: 'reactions', label: 'admin.reactions', color: '#a3e635' },
  { key: 'reports', label: 'admin.reportsSeries', color: '#f87171' },
];

/**
 * A bar chart drawn from the analytics endpoint, one series at a time.
 *
 * No chart library: the series is small, and an SVG of real numbers keeps the bundle
 * honest. An empty day is a zero-height bar, not a gap. One series at a time is a choice,
 * not a shortcut: five series on fourteen days is a thicket nobody can read.
 */
function TrendChart({ points, series }: { points: (Record<SeriesKey, number> & { day: string })[]; series: SeriesKey }) {
  const { t } = useI18n();
  const values = points.map((point) => point[series] ?? 0);
  const max = Math.max(1, ...values);
  const width = 100;
  const slot = width / Math.max(1, points.length);
  const colour = SERIES.find((item) => item.key === series)?.color ?? 'var(--primary)';
  return (
    <div className="mt-3">
      <svg viewBox={`0 0 ${width} 34`} className="h-36 w-full" role="img" aria-label={t('admin.chartLabel')}>
        {values.map((value, index) => {
          const height = (value / max) * 30;
          return (
            <rect
              key={index}
              x={index * slot + slot * 0.18}
              y={32 - height}
              width={slot * 0.64}
              height={Math.max(height, value > 0 ? 0.8 : 0)}
              rx={0.6}
              fill={colour}
            />
          );
        })}
      </svg>
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted">
        <span className="font-medium text-body">
          {t('admin.chartPeak')}: {max}
        </span>
        <span className="ms-auto">
          {points[0]?.day} → {points[points.length - 1]?.day}
        </span>
      </div>
    </div>
  );
}

export function AdminOverview({ onOpenTrend }: { onOpenTrend?: () => void } = {}) {
  const { t, formatNumber, formatDateTime } = useI18n();
  const [series, setSeries] = useState<SeriesKey>('users');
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
        <div className="mt-3 flex flex-wrap gap-1">
          {SERIES.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setSeries(item.key)}
              aria-pressed={series === item.key}
              className={`btn btn-sm ${series === item.key ? 'btn-primary' : 'btn-secondary'}`}
            >
              <span className="inline-block h-2 w-2 rounded-sm" style={{ background: item.color }} />
              {t(item.label)}
            </button>
          ))}
        </div>
        {analytics.data ? (
          <TrendChart points={analytics.data.points} series={series} />
        ) : (
          <Skeleton className="mt-3 h-32 w-full" />
        )}
      </section>

      <section className="card p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Flame className="h-4 w-4" />
            {t('admin.trendNow')}
          </h2>
          {onOpenTrend ? (
            <button type="button" className="text-xs text-[color:var(--primary-text)]" onClick={onOpenTrend}>
              {t('admin.manageTrend')}
            </button>
          ) : null}
        </div>
        {data.trend_top.length === 0 ? (
          <p className="mt-2 text-xs text-muted">{t('admin.trendEmpty')}</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {data.trend_top.map((signal) => (
              <li key={`${signal.target_type}-${signal.label}`} className="flex items-center gap-3 text-xs">
                <Badge tone={signal.weight > 0 ? 'success' : 'danger'}>
                  {signal.weight > 0 ? `+${signal.weight}` : signal.weight}
                </Badge>
                <span className="font-medium">{signal.label}</span>
                <span className="text-muted">{signal.target_type}</span>
                <span className="ms-auto text-muted">{formatDateTime(signal.expires_at)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-[11px] text-muted">
          {data.trend_active} {t('admin.trendActive')}
        </p>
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
        <Stat label={t('admin.reactions')} value={formatNumber(data.total_reactions)} />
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
    onError: (error) => toast.push(errorMessage(error, t, 'common.error'), 'error'),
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
    onError: (error) => toast.push(errorMessage(error, t, 'common.error'), 'error'),
  });

  const test = useMutation({
    mutationFn: () => api.admin.testEmail(recipient.trim() || undefined),
    onSuccess: (data) => {
      setTestError(null);
      setResult(data);
    },
    onError: (error) => {
      setResult(null);
      setTestError(errorMessage(error, t, 'common.error'));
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


/**
 * The weights in force, and the form that sets one.
 *
 * A weight is a lift or a hold-down with an expiry and a reason. It never becomes a
 * permanent flag, so this screen is a list of decisions with dates on them.
 */
export function TrendPanel() {
  const { t, formatDateTime } = useI18n();
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    target_type: 'hashtag' as 'post' | 'hashtag' | 'user',
    target: '',
    weight: '30',
    reason: '',
    hours: '72',
  });

  const signals = useQuery({ queryKey: ['admin-trend'], queryFn: () => api.admin.trend() });

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['admin-trend'] });
    await queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
  };

  const setSignal = useMutation({
    mutationFn: () =>
      api.admin.setTrend({
        target_type: form.target_type,
        target_key: form.target_type === 'hashtag' ? form.target.trim().replace(/^#/, '').toLowerCase() : null,
        target_id: form.target_type === 'hashtag' ? null : form.target.trim(),
        weight: Number(form.weight),
        reason: form.reason.trim(),
        hours: Number(form.hours),
      }),
    onSuccess: async () => {
      setForm({ ...form, target: '', reason: '' });
      await invalidate();
      push(t('admin.trendSaved'), 'success');
    },
    onError: (error) => push(errorMessage(error, t, 'common.error'), 'error'),
  });

  const clear = useMutation({
    mutationFn: (id: string) => api.admin.clearTrend(id),
    onSuccess: async () => {
      await invalidate();
      push(t('admin.trendCleared'), 'success');
    },
    onError: (error) => push(errorMessage(error, t, 'common.error'), 'error'),
  });

  return (
    <div className="space-y-4">
      <section className="card p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Flame className="h-4 w-4" />
          {t('admin.trendSet')}
        </h2>
        <p className="mt-1 text-xs text-muted">{t('admin.trendHint')}</p>
        <form
          className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
          onSubmit={(event) => {
            event.preventDefault();
            setSignal.mutate();
          }}
        >
          <label className="text-xs">
            <span className="mb-1 block text-muted">{t('admin.trendTarget')}</span>
            <select
              className="input w-full"
              value={form.target_type}
              onChange={(event) => setForm({ ...form, target_type: event.target.value as typeof form.target_type })}
            >
              <option value="hashtag">{t('admin.trendHashtag')}</option>
              <option value="post">{t('admin.trendPost')}</option>
              <option value="user">{t('admin.trendUser')}</option>
            </select>
          </label>
          <label className="text-xs">
            <span className="mb-1 block text-muted">
              {form.target_type === 'hashtag' ? t('admin.trendHashtagLabel') : t('admin.trendId')}
            </span>
            <input
              className="input w-full"
              value={form.target}
              onChange={(event) => setForm({ ...form, target: event.target.value })}
              required
            />
          </label>
          <label className="text-xs">
            <span className="mb-1 block text-muted">{t('admin.trendWeight')}</span>
            <input
              className="input w-full"
              type="number"
              min={-100}
              max={100}
              value={form.weight}
              onChange={(event) => setForm({ ...form, weight: event.target.value })}
              required
            />
          </label>
          <label className="text-xs">
            <span className="mb-1 block text-muted">{t('admin.trendReason')}</span>
            <input
              className="input w-full"
              value={form.reason}
              onChange={(event) => setForm({ ...form, reason: event.target.value })}
              required
            />
          </label>
          <label className="text-xs">
            <span className="mb-1 block text-muted">{t('admin.trendHours')}</span>
            <div className="flex gap-2">
              <input
                className="input w-full"
                type="number"
                min={1}
                max={720}
                value={form.hours}
                onChange={(event) => setForm({ ...form, hours: event.target.value })}
                required
              />
              <Button size="sm" type="submit" loading={setSignal.isPending}>
                {t('common.save')}
              </Button>
            </div>
          </label>
        </form>
      </section>

      <section className="card p-5">
        <h2 className="text-sm font-semibold">{t('admin.trendCurrent')}</h2>
        {signals.isLoading ? <Skeleton className="mt-3 h-16 w-full" /> : null}
        {signals.data && signals.data.length === 0 ? (
          <p className="mt-2 text-xs text-muted">{t('admin.trendEmpty')}</p>
        ) : null}
        {signals.data && signals.data.length > 0 ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-muted">
                <tr>
                  <th className="py-2 text-start font-medium">{t('admin.trendTarget')}</th>
                  <th className="py-2 text-start font-medium">{t('admin.trendWeight')}</th>
                  <th className="py-2 text-start font-medium">{t('admin.trendReason')}</th>
                  <th className="py-2 text-start font-medium">{t('admin.trendExpires')}</th>
                  <th className="py-2 text-start font-medium">{t('admin.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {signals.data.map((signal) => (
                  <tr key={signal.id} className="border-t">
                    <td className="py-2">
                      <Badge tone="accent">{signal.target_type}</Badge>{' '}
                      <span className="font-medium">
                        {signal.target_type === 'hashtag' ? `#${signal.target_key}` : signal.target_id}
                      </span>
                    </td>
                    <td className="py-2">
                      <Badge tone={signal.weight > 0 ? 'success' : 'danger'}>
                        {signal.weight > 0 ? `+${signal.weight}` : signal.weight}
                      </Badge>
                    </td>
                    <td className="py-2 text-muted">{signal.reason}</td>
                    <td className="py-2 text-muted">{formatDateTime(signal.expires_at)}</td>
                    <td className="py-2">
                      <Button size="sm" variant="ghost" onClick={() => clear.mutate(signal.id)}>
                        {t('admin.trendClear')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </div>
  );
}


/**
 * Every post and comment, removed ones included.
 *
 * A removed row stays on this list with the moment it was removed, so a decision can be
 * reviewed and undone; nothing leaves the record because it left the feed.
 */
export function ContentPanel() {
  const { t, formatDateTime, formatNumber } = useI18n();
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [kind, setKind] = useState('all');
  const [state, setState] = useState('all');
  const [term, setTerm] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const limit = 25;

  const content = useQuery({
    queryKey: ['admin-content', kind, state, query, page],
    queryFn: () => api.admin.content({ kind, state, q: query || undefined, limit, offset: page * limit }),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['admin-content'] });

  const remove = useMutation({
    mutationFn: (row: { kind: string; id: string }) => api.admin.removeContent(row.kind, row.id),
    onSuccess: async () => {
      await invalidate();
      push(t('admin.contentRemovedToast'), 'success');
    },
    onError: (error) => push(errorMessage(error, t, 'common.error'), 'error'),
  });

  const restore = useMutation({
    mutationFn: (row: { kind: string; id: string }) => api.admin.restoreContent(row.kind, row.id),
    onSuccess: async () => {
      await invalidate();
      push(t('admin.contentRestored'), 'success');
    },
    onError: (error) => push(errorMessage(error, t, 'common.error'), 'error'),
  });

  const rows = content.data?.items ?? [];
  const total = content.data?.total ?? 0;

  return (
    <div className="space-y-4">
      <section className="card p-5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 className="text-sm font-semibold">{t('admin.contentTitle')}</h2>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setPage(0);
              setQuery(term.trim());
            }}
          >
            <select className="input max-w-[9rem]" value={kind} onChange={(event) => { setKind(event.target.value); setPage(0); }}>
              <option value="all">{t('admin.contentAllKinds')}</option>
              <option value="post">{t('admin.contentPosts')}</option>
              <option value="comment">{t('admin.contentComments')}</option>
            </select>
            <select className="input max-w-[10rem]" value={state} onChange={(event) => { setState(event.target.value); setPage(0); }}>
              <option value="all">{t('admin.contentAllStates')}</option>
              <option value="live">{t('admin.contentLive')}</option>
              <option value="removed">{t('admin.contentRemoved')}</option>
            </select>
            <input
              className="input max-w-[16rem]"
              placeholder={t('admin.contentSearch')}
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              aria-label={t('admin.contentSearch')}
            />
            <Button size="sm" type="submit">
              {t('common.search')}
            </Button>
          </form>
        </div>
        <p className="mt-2 text-xs text-muted">
          {formatNumber(total)} {t('admin.contentCount')}
        </p>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="text-muted">
              <tr>
                <th className="py-2 text-start font-medium">{t('admin.contentKind')}</th>
                <th className="py-2 text-start font-medium">{t('admin.contentText')}</th>
                <th className="py-2 text-start font-medium">{t('admin.contentAuthor')}</th>
                <th className="py-2 text-start font-medium">{t('admin.contentWhen')}</th>
                <th className="py-2 text-start font-medium">{t('admin.reportsSeries')}</th>
                <th className="py-2 text-start font-medium">{t('admin.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {content.isLoading ? (
                <tr>
                  <td colSpan={6} className="py-4">
                    <Skeleton className="h-6 w-full" />
                  </td>
                </tr>
              ) : null}
              {rows.map((row) => (
                <tr key={`${row.kind}-${row.id}`} className="border-t">
                  <td className="py-2">
                    <Badge tone={row.kind === 'post' ? 'accent' : 'neutral'}>{row.kind}</Badge>
                  </td>
                  <td className="max-w-[26rem] py-2">
                    <span className={row.removed ? 'text-muted line-through' : ''}>{row.excerpt || '—'}</span>
                    {row.removed ? (
                      <span className="mt-1 block text-[11px] text-[color:var(--danger)]">
                        {t('admin.contentWasRemoved')}
                        {row.removed_at ? ` · ${formatDateTime(row.removed_at)}` : ''}
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2 text-muted">
                    <bdi className="handle">@{row.author_username}</bdi>
                  </td>
                  <td className="py-2 text-muted">{formatDateTime(row.created_at)}</td>
                  <td className="py-2 text-muted">{row.report_count}</td>
                  <td className="py-2">
                    {row.removed ? (
                      <Button size="sm" variant="secondary" onClick={() => restore.mutate({ kind: row.kind, id: row.id })}>
                        {t('admin.contentRestore')}
                      </Button>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => remove.mutate({ kind: row.kind, id: row.id })}>
                        {t('admin.contentRemove')}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!content.isLoading && rows.length === 0 ? (
            <p className="py-4 text-xs text-muted">{t('admin.empty')}</p>
          ) : null}
        </div>

        <div className="mt-3 flex items-center justify-between text-xs">
          <Button size="sm" variant="secondary" disabled={page === 0} onClick={() => setPage(Math.max(0, page - 1))}>
            {t('common.back')}
          </Button>
          <span className="text-muted">
            {page * limit + 1}–{page * limit + rows.length}
          </span>
          <Button
            size="sm"
            variant="secondary"
            disabled={!content.data?.has_more}
            onClick={() => setPage(page + 1)}
          >
            {t('common.confirm')}
          </Button>
        </div>
      </section>
    </div>
  );
}


/**
 * The reports queue: what people flagged, and the decision that closes each one.
 *
 * The queue is the same one moderators use — same rows, same decisions — because a second
 * copy of moderation would drift. An admin sees it here, next to everything else.
 */
export function ReportsPanel() {
  const { t, formatDateTime, formatNumber } = useI18n();
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<'open' | 'resolved' | 'dismissed' | ''>('open');
  const [note, setNote] = useState('');
  const [openFor, setOpenFor] = useState<string | null>(null);

  const queue = useQuery({
    queryKey: ['admin-reports', status],
    queryFn: () => api.moderation.queue({ status: status || undefined, limit: 25 }),
  });
  const summary = useQuery({ queryKey: ['admin-reports-summary'], queryFn: () => api.moderation.summary() });

  const decide = useMutation({
    mutationFn: (input: { id: string; action: 'none' | 'warn' | 'remove_content' | 'suspend_user' }) =>
      api.moderation.resolve(input.id, { action: input.action, note: note.trim() || null }),
    onSuccess: async () => {
      setOpenFor(null);
      setNote('');
      await queryClient.invalidateQueries({ queryKey: ['admin-reports'] });
      await queryClient.invalidateQueries({ queryKey: ['admin-reports-summary'] });
      push(t('admin.reportClosed'), 'success');
    },
    onError: (error) => push(errorMessage(error, t, 'common.error'), 'error'),
  });

  const rows = queue.data?.items ?? [];

  return (
    <div className="space-y-4">
      <section className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{t('admin.reportsQueue')}</h2>
          <div className="flex items-center gap-2">
            {summary.data ? (
              <span className="text-xs text-muted">
                {formatNumber(summary.data.open_total)} {t('admin.reportsOpenCount')}
              </span>
            ) : null}
            <select className="input max-w-[10rem]" value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
              <option value="open">{t('admin.reportsOpenOnly')}</option>
              <option value="resolved">{t('admin.reportsResolved')}</option>
              <option value="dismissed">{t('admin.reportsDismissed')}</option>
              <option value="">{t('admin.contentAllStates')}</option>
            </select>
          </div>
        </div>

        {queue.isLoading ? <Skeleton className="mt-3 h-24 w-full" /> : null}
        {!queue.isLoading && rows.length === 0 ? (
          <p className="mt-3 text-xs text-muted">{t('admin.reportsEmpty')}</p>
        ) : null}

        <ul className="mt-3 space-y-2">
          {rows.map((report) => (
            <li key={report.id} className="rounded-xl border bg-surface p-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge tone={report.status === 'open' ? 'accent' : 'neutral'}>{report.status}</Badge>
                <Badge tone="neutral">{report.target_type}</Badge>
                <span className="font-medium">{report.reason}</span>
                {report.target_state !== 'visible' ? (
                  <Badge tone="danger">{report.target_state}</Badge>
                ) : null}
                <span className="ms-auto text-muted">{formatDateTime(report.created_at)}</span>
              </div>
              {report.target_text || report.excerpt ? (
                <p className="mt-2 text-xs text-muted">{report.target_text ?? report.excerpt}</p>
              ) : null}
              {report.details ? <p className="mt-1 text-xs">{report.details}</p> : null}
              <p className="mt-1 text-[11px] text-muted">
                {report.reporter ? `@${report.reporter.username}` : t('admin.reportsAnonymous')}
                {report.resolution_note ? ` · ${report.resolution_note}` : ''}
              </p>

              {report.status === 'open' ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="ghost" onClick={() => decide.mutate({ id: report.id, action: 'none' })}>
                    {t('admin.reportDismiss')}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    title={t('admin.reportWarnHint')}
                    disabled={openFor !== report.id || note.trim().length === 0}
                    onClick={() => decide.mutate({ id: report.id, action: 'warn' })}
                  >
                    {t('admin.reportWarn')}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => decide.mutate({ id: report.id, action: 'remove_content' })}>
                    {t('admin.reportRemove')}
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => decide.mutate({ id: report.id, action: 'suspend_user' })}>
                    {t('admin.reportSuspend')}
                  </Button>
                  <button
                    type="button"
                    className="text-[11px] text-muted underline"
                    onClick={() => setOpenFor(openFor === report.id ? null : report.id)}
                  >
                    {t('admin.reportAddNote')}
                  </button>
                  <span className="text-[11px] text-muted">{t('admin.reportWarnHint')}</span>
                  {openFor === report.id ? (
                    <input
                      className="input w-full max-w-[24rem]"
                      placeholder={t('admin.reportNote')}
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      aria-label={t('admin.reportNote')}
                    />
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}


/** Pages and groups: what exists, who runs it, how big it is, and how to take it down. */
export function ContainersPanel() {
  const { t, formatDateTime, formatNumber } = useI18n();
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [kind, setKind] = useState('all');
  const [state, setState] = useState('live');
  const [term, setTerm] = useState('');
  const [query, setQuery] = useState('');

  const listed = useQuery({
    queryKey: ['admin-containers', kind, state, query],
    queryFn: () => api.admin.containers({ kind, state, q: query || undefined }),
  });

  const remove = useMutation({
    mutationFn: (row: { kind: string; container_id: string }) =>
      api.admin.removeContainer(row.kind, row.container_id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin-containers'] });
      push(t('admin.containerRemoved'), 'success');
    },
    onError: (error) => push(errorMessage(error, t, 'common.error'), 'error'),
  });

  const rows = listed.data?.items ?? [];

  return (
    <div className="space-y-4">
      <section className="card p-5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 className="text-sm font-semibold">{t('admin.containersTitle')}</h2>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setQuery(term.trim());
            }}
          >
            <select className="input max-w-[9rem]" value={kind} onChange={(event) => setKind(event.target.value)}>
              <option value="all">{t('admin.contentAllKinds')}</option>
              <option value="page">{t('nav.pages')}</option>
              <option value="group">{t('nav.groups')}</option>
            </select>
            <select className="input max-w-[10rem]" value={state} onChange={(event) => setState(event.target.value)}>
              <option value="live">{t('admin.contentLive')}</option>
              <option value="removed">{t('admin.contentRemoved')}</option>
              <option value="all">{t('admin.contentAllStates')}</option>
            </select>
            <input
              className="input max-w-[16rem]"
              placeholder={t('admin.containerSearch')}
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              aria-label={t('admin.containerSearch')}
            />
            <Button size="sm" type="submit">
              {t('common.search')}
            </Button>
          </form>
        </div>
        <p className="mt-2 text-xs text-muted">
          {formatNumber(listed.data?.total ?? 0)} {t('admin.contentCount')}
        </p>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="text-muted">
              <tr>
                <th className="py-2 text-start font-medium">{t('admin.contentKind')}</th>
                <th className="py-2 text-start font-medium">{t('admin.containerName')}</th>
                <th className="py-2 text-start font-medium">{t('admin.containerOwner')}</th>
                <th className="py-2 text-start font-medium">{t('admin.containerMembers')}</th>
                <th className="py-2 text-start font-medium">{t('admin.posts')}</th>
                <th className="py-2 text-start font-medium">{t('admin.contentWhen')}</th>
                <th className="py-2 text-start font-medium">{t('admin.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {listed.isLoading ? (
                <tr>
                  <td colSpan={7} className="py-4">
                    <Skeleton className="h-6 w-full" />
                  </td>
                </tr>
              ) : null}
              {rows.map((row) => (
                <tr key={`${row.kind}-${row.id}`} className="border-t">
                  <td className="py-2">
                    <Badge tone={row.kind === 'page' ? 'accent' : 'neutral'}>{row.kind}</Badge>
                  </td>
                  <td className="py-2">
                    <span className={row.removed ? 'text-muted line-through' : 'font-medium'}>{row.name}</span>
                    <span className="block text-muted">/{row.slug}</span>
                  </td>
                  <td className="py-2 text-muted">
                    <bdi className="handle">@{row.owner_username}</bdi>
                  </td>
                  <td className="py-2 text-muted">{formatNumber(row.members)}</td>
                  <td className="py-2 text-muted">{formatNumber(row.posts)}</td>
                  <td className="py-2 text-muted">{formatDateTime(row.created_at)}</td>
                  <td className="py-2">
                    {row.removed ? (
                      <span className="text-[11px] text-[color:var(--danger)]">{t('admin.contentWasRemoved')}</span>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => remove.mutate(row)}>
                        {t('admin.contentRemove')}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!listed.isLoading && rows.length === 0 ? (
            <p className="py-4 text-xs text-muted">{t('admin.empty')}</p>
          ) : null}
        </div>
      </section>
    </div>
  );
}


/** The titles ladder: how many people stand on each rung, and what one person holds. */
export function TitlesPanel() {
  const { t, formatDateTime, formatNumber } = useI18n();
  const [term, setTerm] = useState('');
  const [query, setQuery] = useState('');

  const data = useQuery({ queryKey: ['admin-titles', query], queryFn: () => api.admin.titles(query || undefined) });

  return (
    <div className="space-y-4">
      <section className="grid gap-2 sm:grid-cols-3">
        <Stat label={t('admin.titlesCatalogue')} value={formatNumber(data.data?.catalogue_size ?? 0)} />
        <Stat label={t('admin.titlesGranted')} value={formatNumber(data.data?.granted_total ?? 0)} />
        <Stat label={t('admin.titlesHolders2')} value={formatNumber(data.data?.holders ?? 0)} />
      </section>

      <section className="card p-5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 className="text-sm font-semibold">{t('admin.titlesLadder')}</h2>
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setQuery(term.trim());
            }}
          >
            <input
              className="input max-w-[18rem]"
              placeholder={t('admin.titlesSearch')}
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              aria-label={t('admin.titlesSearch')}
            />
            <Button size="sm" type="submit">
              {t('common.search')}
            </Button>
          </form>
        </div>

        {data.data?.person ? (
          <div className="mt-3 rounded-xl border bg-surface p-3">
            <p className="text-sm font-semibold">
              <bdi className="handle">@{data.data.person.username}</bdi> · {data.data.person.display_name}
            </p>
            {data.data.person.titles.length === 0 ? (
              <p className="mt-1 text-xs text-muted">{t('admin.titlesNone')}</p>
            ) : (
              <ul className="mt-2 flex flex-wrap gap-2">
                {data.data.person.titles.map((title) => (
                  <li key={title.year} className="rounded-lg border px-2 py-1 text-xs">
                    <span className="text-muted">{title.year}</span> · {title.ar}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="text-muted">
              <tr>
                <th className="py-2 text-start font-medium">{t('admin.titlesYear')}</th>
                <th className="py-2 text-start font-medium">{t('admin.titlesName')}</th>
                <th className="py-2 text-start font-medium">{t('admin.titlesHolders2')}</th>
              </tr>
            </thead>
            <tbody>
              {data.isLoading ? (
                <tr>
                  <td colSpan={3} className="py-4">
                    <Skeleton className="h-6 w-full" />
                  </td>
                </tr>
              ) : null}
              {(data.data?.catalogue ?? []).map((title) => (
                <tr key={title.key} className="border-t">
                  <td className="py-1.5 text-muted">{title.year}</td>
                  <td className="py-1.5">{title.ar}</td>
                  <td className="py-1.5 text-muted">{formatNumber(title.holders)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card p-5">
        <h2 className="text-sm font-semibold">{t('admin.titlesRecent')}</h2>
        {data.data && data.data.recent.length === 0 ? (
          <p className="mt-2 text-xs text-muted">{t('admin.noHistory')}</p>
        ) : null}
        <ul className="mt-2 space-y-1 text-xs">
          {(data.data?.recent ?? []).map((row, index) => (
            <li key={index} className="flex items-center gap-2">
              <bdi className="handle text-muted">@{row.username}</bdi>
              <span>{row.title_ar}</span>
              <span className="ms-auto text-muted">{formatDateTime(row.awarded_at)}</span>
            </li>
          ))}
        </ul>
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
    { value: 'content', label: t('admin.contentTab'), icon: <FileText className="h-4 w-4" /> },
    { value: 'reports', label: t('admin.reportsTab'), icon: <Flag className="h-4 w-4" /> },
    { value: 'containers', label: t('admin.containersTab'), icon: <Layers className="h-4 w-4" /> },
    { value: 'titles', label: t('admin.titlesTab'), icon: <Award className="h-4 w-4" /> },
    { value: 'trend', label: t('admin.trendTab'), icon: <Flame className="h-4 w-4" /> },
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
