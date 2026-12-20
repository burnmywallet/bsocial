import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Check, UserPlus, Users, X } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n';

export function FriendsPage() {
  const { t, formatDate } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();

  const friends = useQuery({ queryKey: ['friends'], queryFn: () => api.friends.list(50) });
  const requests = useQuery({ queryKey: ['friend-requests'], queryFn: () => api.friends.requests() });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['friends'] });
    void queryClient.invalidateQueries({ queryKey: ['friend-requests'] });
    void queryClient.invalidateQueries({ queryKey: ['public-user'] });
  };
  const fail = (err: unknown) => toast.push(err instanceof ApiError ? err.message : t('feed.genericError'), 'error');

  const accept = useMutation({
    mutationFn: (id: string) => api.friends.accept(id),
    onSuccess: () => {
      toast.push(t('friends.accepted'), 'success');
      refresh();
    },
    onError: fail,
  });
  const decline = useMutation({
    mutationFn: (id: string) => api.friends.decline(id),
    onSuccess: () => {
      toast.push(t('friends.declined'), 'info');
      refresh();
    },
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: (username: string) => api.friends.remove(username),
    onSuccess: () => {
      toast.push(t('friends.removed'), 'info');
      refresh();
    },
    onError: fail,
  });

  return (
    <div className="space-y-5">
      <header>
        <h1 className="sr-only text-xl font-bold lg:not-sr-only">{t('friends.title')}</h1>
        <p className="mt-1 text-sm text-muted">{t('friends.subtitle')}</p>
      </header>

      <section className="card p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <UserPlus className="h-4 w-4 text-[color:var(--primary-text)]" />
          {t('friends.incoming')}
        </h2>
        <div className="mt-3 divide-y">
          {requests.isLoading ? <Skeleton className="h-12 w-full" /> : null}
          {requests.data && requests.data.incoming.length > 0 ? (
            requests.data.incoming.map((request) => (
              <div key={request.id} className="flex items-center gap-3 py-3">
                <Avatar src={request.user.avatar_url} name={request.user.display_name} />
                <div className="min-w-0 flex-1">
                  <Link to={`/u/${request.user.username}`} className="truncate text-sm font-medium hover:underline">
                    {request.user.display_name}
                  </Link>
                  <p className="truncate text-xs text-muted"><bdi className="handle">@{request.user.username}</bdi></p>
                </div>
                <Button size="sm" loading={accept.isPending} onClick={() => accept.mutate(request.id)}>
                  <Check className="h-3.5 w-3.5" />
                  {t('friends.accept')}
                </Button>
                <Button size="sm" variant="ghost" loading={decline.isPending} onClick={() => decline.mutate(request.id)}>
                  <X className="h-3.5 w-3.5" />
                  {t('friends.decline')}
                </Button>
              </div>
            ))
          ) : requests.isLoading ? null : (
            <p className="py-3 text-xs text-muted">{t('friends.incomingEmpty')}</p>
          )}
        </div>
      </section>

      <section className="card p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Users className="h-4 w-4 text-[color:var(--primary-text)]" />
          {t('friends.list')}
        </h2>
        <div className="mt-3 divide-y">
          {friends.isLoading ? <Skeleton className="h-12 w-full" /> : null}
          {friends.data && friends.data.items.length > 0 ? (
            friends.data.items.map((friend) => (
              <div key={friend.id} className="flex items-center gap-3 py-3">
                <Avatar src={friend.avatar_url} name={friend.display_name} />
                <div className="min-w-0 flex-1">
                  <Link to={`/u/${friend.username}`} className="truncate text-sm font-medium hover:underline">
                    {friend.display_name}
                  </Link>
                  <p className="truncate text-xs text-muted"><bdi className="handle">@{friend.username}</bdi></p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  loading={remove.isPending}
                  onClick={() => {
                    if (window.confirm(t('friends.removeConfirm'))) remove.mutate(friend.username);
                  }}
                >
                  {t('friends.removeFriend')}
                </Button>
              </div>
            ))
          ) : friends.isLoading ? null : (
            <EmptyState title={t('friends.listEmpty')} />
          )}
        </div>
      </section>

      {requests.data && requests.data.outgoing.length > 0 ? (
        <section className="card p-5">
          <h2 className="text-sm font-semibold">{t('friends.outgoing')}</h2>
          <ul className="mt-3 space-y-2">
            {requests.data.outgoing.map((request) => (
              <li key={request.id} className="flex items-center justify-between gap-2 text-xs">
                <Link to={`/u/${request.user.username}`} className="hover:underline">
                  {request.user.display_name}
                </Link>
                <time className="text-muted" dateTime={request.created_at}>
                  {formatDate(request.created_at)}
                </time>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
