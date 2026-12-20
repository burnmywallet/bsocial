import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { AtSign, Bell, Heart, Mail, MessageCircle, UserPlus, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { Switch } from '@/components/ui/Switch';
import { useI18n } from '@/i18n';
import { useAuth } from '@/features/auth/AuthProvider';
import type { AppNotification, NotificationType } from '@/lib/types';

const icons: Record<NotificationType, typeof Bell> = {
  reaction: Heart,
  comment: MessageCircle,
  reply: AtSign,
  follow: UserPlus,
  friend_request: Users,
  friend_accepted: Users,
  message: Mail,
};

const labelKeys: Record<NotificationType, string> = {
  reaction: 'notifications.reacted',
  comment: 'notifications.commented',
  reply: 'notifications.replied',
  follow: 'notifications.followed',
  friend_request: 'notifications.friendRequest',
  friend_accepted: 'notifications.friendAccepted',
  message: 'notifications.messaged',
};

/** Every type the API can send. A type missing here would render a blank row. */
const order: NotificationType[] = [
  'reaction',
  'comment',
  'reply',
  'message',
  'follow',
  'friend_request',
  'friend_accepted',
];

/** "3 minutes ago" reads faster than a date on something that just happened. */
function relativeTime(value: string, lang: string): string {
  const seconds = Math.round((new Date(value).getTime() - Date.now()) / 1000);
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [
    ['second', 60],
    ['minute', 60],
    ['hour', 24],
    ['day', 7],
    ['week', 4.35],
    ['month', 12],
    ['year', Number.POSITIVE_INFINITY],
  ];
  let amount = seconds;
  for (const [unit, size] of steps) {
    if (Math.abs(amount) < size) {
      return new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(Math.round(amount), unit);
    }
    amount /= size;
  }
  return new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(Math.round(amount), 'year');
}

export function NotificationsPage() {
  const { t, lang, formatDateTime } = useI18n();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [filter, setFilter] = useState<NotificationType | 'all'>('all');
  const list = useQuery({ queryKey: ['notifications', 'list'], queryFn: () => api.notifications.list({ limit: 30 }) });
  const prefs = useQuery({ queryKey: ['notifications', 'prefs'], queryFn: () => api.notifications.preferences() });
  const { user } = useAuth();
  const emailAllowed = user?.settings.email_notifications ?? false;

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  const readOne = useMutation({ mutationFn: (id: string) => api.notifications.read(id), onSuccess: refresh });
  const readAll = useMutation({ mutationFn: () => api.notifications.readAll(), onSuccess: refresh });
  const togglePref = useMutation({
    mutationFn: ({ type, in_app, email }: { type: NotificationType; in_app?: boolean; email?: boolean }) =>
      api.notifications.updatePreference(type, { in_app, email }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications', 'prefs'] }),
  });

  function open(item: AppNotification) {
    if (!item.read_at) readOne.mutate(item.id);
    const postId = item.payload?.post_id;
    if (item.type === 'message') navigate('/messages');
    else if (item.type === 'follow' && item.actor) navigate(`/u/${item.actor.username}`);
    else if (item.type.startsWith('friend')) navigate('/friends');
    else if (postId) navigate(`/p/${postId}`);
    else if (item.target_type === 'post' && item.target_id) navigate(`/p/${item.target_id}`);
    else navigate('/home');
  }

  const items = useMemo(() => list.data?.items ?? [], [list.data]);
  const presentTypes = order.filter((type) => items.some((item) => item.type === type));
  const visible = filter === 'all' ? items : items.filter((item) => item.type === filter);
  const fresh = visible.filter((item) => !item.read_at);
  const earlier = visible.filter((item) => item.read_at);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="sr-only text-xl font-bold lg:not-sr-only">{t('notifications.title')}</h1>
          <p className="mt-1 text-sm text-muted">{t('notifications.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          {list.data && list.data.unread > 0 ? (
            <span className="text-xs text-muted">{t('notifications.unread', { count: list.data.unread })}</span>
          ) : null}
          <Button
            size="sm"
            variant="secondary"
            loading={readAll.isPending}
            disabled={!list.data || list.data.unread === 0}
            onClick={() => readAll.mutate()}
          >
            {t('notifications.markAllRead')}
          </Button>
        </div>
      </header>

      <div className="flex flex-wrap gap-1">
        {(['all', ...presentTypes] as (NotificationType | 'all')[]).map((type) => {
          const active = filter === type;
          const count = type === 'all' ? items.length : items.filter((item) => item.type === type).length;
          return (
            <button
              key={type}
              type="button"
              onClick={() => setFilter(type)}
              className={`btn btn-sm ${active ? 'btn-primary' : 'btn-secondary'}`}
              aria-pressed={active}
            >
              {type === 'all' ? t('notifications.filterAll') : t(labelKeys[type])}
              <span className="ms-1 text-[11px] opacity-70">{count}</span>
            </button>
          );
        })}
      </div>

      {list.isLoading ? (
        <section className="card space-y-3 p-4">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </section>
      ) : visible.length === 0 ? (
        <section className="card p-6">
          <EmptyState title={t('notifications.empty')} />
        </section>
      ) : (
        [['new', fresh], ['earlier', earlier]].map(([group, groupItems]) => {
          const rows = groupItems as AppNotification[];
          if (rows.length === 0) return null;
          return (
            <section key={group as string} className="card overflow-hidden">
              <h2 className="border-b px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
                {group === 'new' ? t('notifications.groupNew') : t('notifications.groupEarlier')}
              </h2>
              <ul className="divide-y">
                {rows.map((item) => {
                  const Icon = icons[item.type];
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => open(item)}
                        className={
                          item.read_at
                            ? 'flex w-full items-start gap-3 px-4 py-3 text-start hover:bg-surface-2'
                            : 'flex w-full items-start gap-3 bg-[color:var(--primary)]/5 px-4 py-3 text-start hover:bg-surface-2'
                        }
                      >
                        <span className="relative mt-0.5 shrink-0">
                          {item.actor ? (
                            <Avatar src={item.actor.avatar_url} name={item.actor.display_name} size="md" />
                          ) : (
                            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-2 text-[color:var(--primary-text)]">
                              <Icon className="h-4 w-4" />
                            </span>
                          )}
                          <span className="absolute -end-1 -bottom-1 flex h-5 w-5 items-center justify-center rounded-full bg-[color:var(--surface)] text-[color:var(--primary-text)] ring-1 ring-[color:var(--border)]">
                            <Icon className="h-3 w-3" />
                          </span>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm">
                            {/* The whole row is the button, so the name is not a link of
                                its own: a nested link would take the click to the profile
                                instead of the post the notification is about. */}
                            <span className="font-semibold">{item.actor?.display_name ?? 'Bsocial'}</span>{' '}
                            {t(labelKeys[item.type])}
                          </span>
                          {item.payload?.excerpt ? (
                            <span className="mt-0.5 block truncate text-xs text-muted">“{item.payload.excerpt}”</span>
                          ) : null}
                          <time
                            className="mt-0.5 block text-[11px] text-muted"
                            dateTime={item.created_at}
                            title={formatDateTime(item.created_at)}
                          >
                            {relativeTime(item.created_at, lang)}
                          </time>
                        </span>
                        {item.read_at ? null : (
                          <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-[color:var(--primary)]" aria-hidden />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })
      )}

      <section className="card p-5">
        <h2 className="text-sm font-semibold">{t('notifications.prefsTitle')}</h2>
        <p className="mt-1 text-xs text-muted">{t('notifications.prefsBody')}</p>
        <ul className="mt-3 divide-y">
          {order.map((type) => {
            const current = prefs.data?.find((item) => item.type === type);
            return (
              <li key={type} className="grid grid-cols-[1fr_auto_auto] items-center gap-3 py-2">
                <span className="text-sm">{t(labelKeys[type])}</span>
                <Switch
                  checked={current?.in_app ?? true}
                  label={t('notifications.inApp')}
                  onChange={(checked) => togglePref.mutate({ type, in_app: checked })}
                />
                {/* Email is the second switch on purpose: the account-wide email setting
                    in privacy turns the whole channel off, and this one picks the types. */}
                <Switch
                  checked={current?.email ?? false}
                  label={t('notifications.byEmail')}
                  disabled={!emailAllowed}
                  hint={emailAllowed ? undefined : t('notifications.emailOffHint')}
                  onChange={(checked) => togglePref.mutate({ type, email: checked })}
                />
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
