import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { useI18n } from '@/i18n';

export function NotificationBell({ compact = false }: { compact?: boolean }) {
  const { user } = useAuth();
  const { t } = useI18n();
  const { data } = useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: () => api.notifications.unreadCount(),
    enabled: Boolean(user),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  if (!user) return null;
  const unread = data?.unread ?? 0;

  return (
    <Link
      to="/notifications"
      className={
        compact
          ? 'relative rounded-lg p-2 text-muted hover:bg-surface-2'
          : 'flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-muted hover:bg-surface-2'
      }
      aria-label={unread > 0 ? `${t('notifications.title')} (${unread})` : t('notifications.title')}
    >
      <span className="relative">
        <Bell className="h-5 w-5" />
        {unread > 0 ? (
          <span className="absolute -end-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[color:var(--badge)] px-1 text-[10px] font-bold text-white">
            {unread > 99 ? '99+' : unread}
          </span>
        ) : null}
      </span>
      {compact ? null : <span>{t('notifications.title')}</span>}
    </Link>
  );
}
