import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Activity, CalendarCheck, CheckCircle2, ShieldCheck, Sparkles, UserPlus, XCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { useI18n } from '@/i18n';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn, profileCompletion } from '@/lib/utils';
import { UserRow } from '@/features/people/UserRow';
import { Feed } from '@/features/feed/Feed';

export function HomePage() {
  const { t, formatDateTime, formatNumber } = useI18n();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const self = useQuery({
    queryKey: ['public-user', user?.username],
    queryFn: () => api.users.get(user!.username),
    enabled: Boolean(user),
  });
  const suggested = useQuery({
    queryKey: ['users', 'suggested'],
    queryFn: () => api.users.list({ limit: 4 }),
  });
  const history = useQuery({ queryKey: ['login-history'], queryFn: () => api.auth.loginHistory() });
  const requests = useQuery({ queryKey: ['follow-requests'], queryFn: () => api.me.followRequests() });

  const follow = useMutation({
    mutationFn: (username: string) => api.users.follow(username),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['users'] }),
  });

  if (!user) return null;
  const completion = profileCompletion(user.profile);
  const suggestions = (suggested.data?.items ?? []).filter((item) => item.id !== user.id);

  const stats = [
    {
      label: t('home.followers'),
      value: formatNumber(self.data?.followers_count ?? 0),
      icon: <UserPlus className="h-4 w-4" />,
      href: `/u/${user.username}`,
    },
    {
      label: t('home.following'),
      value: formatNumber(self.data?.following_count ?? 0),
      icon: <Activity className="h-4 w-4" />,
      href: `/u/${user.username}`,
    },
    {
      label: t('home.posts'),
      value: formatNumber(self.data?.posts_count ?? 0),
      icon: <Sparkles className="h-4 w-4" />,
      href: '/home',
    },
  ];

  return (
    <div className="space-y-6">
      {/* The home screen opens on the person, the way a native feed does: a compact
          identity row and three counters, then the content. The cover image and the
          two-column dashboard belonged to the web layout. */}
      <header className="flex items-center gap-3">
        <Link to={`/u/${user.username}`} className="shrink-0">
          <Avatar src={user.avatar_url} name={user.display_name} size="lg" ring />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-title-sm font-semibold">{user.display_name}</h1>
          <p className="truncate text-meta text-muted"><bdi className="handle">@{user.username}</bdi></p>
        </div>
        <Link to="/settings" className="shrink-0">
          <Button size="sm" variant="secondary">
            {t('home.editProfile')}
          </Button>
        </Link>
      </header>

      <div className="grid grid-cols-3 rounded-2xl bg-surface">
        {stats.map((stat, index) => (
          <Link
            key={stat.label}
            to={stat.href}
            className={cn('flex flex-col items-center gap-0.5 py-3', index > 0 && 'border-s')}
          >
            <span className="text-title-sm font-semibold">{stat.value}</span>
            <span className="text-caption text-muted">{stat.label}</span>
          </Link>
        ))}
      </div>

      {/* minmax(0, ...) rather than a plain fraction: a fraction track is never narrower
          than its content's minimum, and the right column's rows (a user agent, a date) are
          nowrap, which pushed the whole page sideways just above the lg breakpoint. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="space-y-4">
          <Feed />

          <div className="card p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">{t('home.profileCompletion')}</h2>
              <span className="text-sm font-semibold text-[color:var(--primary-text)]">{completion}%</span>
            </div>
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-surface-2">
              <div className="h-full rounded-full" style={{ width: `${completion}%`, background: 'var(--gradient)' }} />
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Badge tone={user.email_verified ? 'success' : 'danger'}>
                {user.email_verified ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                {t('home.emailStatus')}: {user.email_verified ? t('home.verified') : t('home.unverified')}
              </Badge>
              <Badge tone={user.two_factor_enabled ? 'success' : 'neutral'}>
                <ShieldCheck className="h-3 w-3" />
                {t('home.twoFactor')}: {user.two_factor_enabled ? t('home.enabled') : t('home.disabled')}
              </Badge>
              <Badge tone="primary">
                {user.profile.visibility === 'public' ? t('settings.visibilityPublic') : t('settings.visibilityPrivate')}
              </Badge>
            </div>
          </div>

          <div className="card p-5">
            <h2 className="text-sm font-semibold">{t('home.suggested')}</h2>
            <div className="divide-y">
              {suggested.isLoading ? (
                <div className="space-y-3 py-4">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              ) : suggestions.length > 0 ? (
                suggestions.map((item) => (
                  <UserRow
                    key={item.id}
                    user={item}
                    onFollow={(username) => follow.mutate(username)}
                    busy={follow.isPending}
                  />
                ))
              ) : (
                <div className="py-4">
                  <EmptyState title={t('home.suggestedEmpty')} />
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="space-y-4">
          <div className="card p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <UserPlus className="h-4 w-4 text-[color:var(--primary-text)]" />
              {t('profile.requestsTitle')}
            </h2>
            <div className="mt-2 space-y-2">
              {requests.data && requests.data.length > 0 ? (
                requests.data.map((request) => (
                  <div key={request.id} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{request.user.display_name}</p>
                      <p className="truncate text-xs text-muted"><bdi className="handle">@{request.user.username}</bdi></p>
                    </div>
                    <div className="flex gap-1.5">
                      <Button
                        size="sm"
                        onClick={async () => {
                          await api.me.acceptRequest(request.id);
                          await queryClient.invalidateQueries({ queryKey: ['follow-requests'] });
                        }}
                      >
                        {t('profile.accept')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          await api.me.declineRequest(request.id);
                          await queryClient.invalidateQueries({ queryKey: ['follow-requests'] });
                        }}
                      >
                        {t('profile.decline')}
                      </Button>
                    </div>
                  </div>
                ))
              ) : (
                <p className="py-2 text-xs text-muted">{t('profile.requestsEmpty')}</p>
              )}
            </div>
          </div>

          <div className="card p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <CalendarCheck className="h-4 w-4 text-[color:var(--primary-text)]" />
              {t('home.recentActivity')}
            </h2>
            <ul className="mt-3 space-y-2">
              {history.isLoading ? <Skeleton className="h-8 w-full" /> : null}
              {history.data && history.data.length > 0 ? (
                history.data.slice(0, 5).map((event) => (
                  <li key={event.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-muted">{event.user_agent ? event.user_agent.slice(0, 28) : event.ip_address ?? '—'}</span>
                    <span className={event.success ? 'text-[color:var(--success)]' : 'text-[color:var(--danger)]'}>
                      {event.success ? t('settings.success') : t('settings.failed')}
                    </span>
                    <time className="shrink-0 text-muted">{formatDateTime(event.created_at)}</time>
                  </li>
                ))
              ) : (
                <li className="text-xs text-muted">{t('home.noActivity')}</li>
              )}
            </ul>
            <Link to="/settings/account" className="mt-3 inline-block text-xs link">
              {t('home.security')}
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
