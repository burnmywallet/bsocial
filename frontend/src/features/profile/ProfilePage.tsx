import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, CalendarDays, Globe, Link2, Lock, MapPin, ShieldOff, UserMinus, UserPlus } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { useI18n } from '@/i18n';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { UserRow } from '@/features/people/UserRow';

export function ProfilePage() {
  const { username = '' } = useParams();
  const { t, formatDate, formatNumber } = useI18n();
  const { user: me, status } = useAuth();
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [list, setList] = useState<'followers' | 'following' | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['public-user', username],
    queryFn: () => api.users.get(username),
    enabled: Boolean(username),
    retry: false,
  });

  const listQuery = useQuery({
    queryKey: ['user-list', username, list],
    queryFn: () => (list === 'followers' ? api.users.followers(username) : api.users.following(username)),
    enabled: Boolean(list),
    retry: false,
  });

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['public-user', username] });
    await queryClient.invalidateQueries({ queryKey: ['user-list', username] });
  };

  const follow = useMutation({
    mutationFn: () => api.users.follow(username),
    onSuccess: invalidate,
    onError: (err) => push(err instanceof ApiError ? err.message : t('common.error'), 'error'),
  });
  const unfollow = useMutation({
    mutationFn: () => api.users.unfollow(username),
    onSuccess: invalidate,
    onError: (err) => push(err instanceof ApiError ? err.message : t('common.error'), 'error'),
  });
  const block = useMutation({
    mutationFn: () => (data?.is_blocked ? api.users.unblock(username) : api.users.block(username)),
    onSuccess: invalidate,
    onError: (err) => push(err instanceof ApiError ? err.message : t('common.error'), 'error'),
  });

  if (isLoading) return <SkeletonCard />;
  if (error || !data) {
    return <EmptyState title={t('profile.notFound')} />;
  }

  const isSelf = me?.id === data.id;
  const listDenied = listQuery.error instanceof ApiError && listQuery.error.status === 403;
  const cover = data.profile?.cover;
  const followLabel =
    data.follow_status === 'pending' ? t('profile.requested') : data.is_following ? t('profile.unfollow') : t('profile.follow');

  return (
    <div className="space-y-5">
      <section className="card overflow-hidden">
        <div
          className="h-40 w-full sm:h-56"
          style={
            cover
              ? { backgroundImage: `url(${cover.url})`, backgroundSize: 'cover', backgroundPosition: 'center' }
              : { background: 'var(--gradient)', opacity: 0.9 }
          }
        />
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-end gap-4">
            <div className="-mt-14">
              <Avatar src={data.avatar_url} name={data.display_name} size="xl" ring />
            </div>
            <div>
              <h1 className="flex items-center gap-2 text-xl font-bold">
                {data.display_name}
                {data.profile?.verification_status === 'approved' ? (
                  <BadgeCheck className="h-4 w-4 text-[color:var(--primary)]" aria-label="verified" />
                ) : null}
                {data.is_private ? <Lock className="h-3.5 w-3.5 text-muted" /> : null}
              </h1>
              <p className="text-sm text-muted">@{data.username}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {isSelf ? (
              <Link to="/settings">
                <Button size="sm" variant="secondary">
                  {t('profile.edit')}
                </Button>
              </Link>
            ) : status === 'authenticated' ? (
              <>
                <Button
                  size="sm"
                  variant={data.is_following || data.follow_status === 'pending' ? 'secondary' : 'primary'}
                  loading={follow.isPending || unfollow.isPending}
                  onClick={() =>
                    data.is_following || data.follow_status === 'pending' ? unfollow.mutate() : follow.mutate()
                  }
                >
                  {data.follow_status === 'pending' ? (
                    <UserMinus className="h-3.5 w-3.5" />
                  ) : (
                    <UserPlus className="h-3.5 w-3.5" />
                  )}
                  {followLabel}
                </Button>
                <Button size="sm" variant="ghost" loading={block.isPending} onClick={() => block.mutate()}>
                  <ShieldOff className="h-3.5 w-3.5" />
                  {data.is_blocked ? t('profile.unblock') : t('profile.block')}
                </Button>
              </>
            ) : (
              <Link to="/login">
                <Button size="sm">{t('profile.follow')}</Button>
              </Link>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 border-t px-5 py-3 text-xs text-muted">
          {data.restricted ? (
            <>
              <span>
                <strong className="text-text">{formatNumber(data.followers_count)}</strong> {t('profile.followers')}
              </span>
              <span>
                <strong className="text-text">{formatNumber(data.following_count)}</strong> {t('profile.following')}
              </span>
            </>
          ) : (
            <>
              <button type="button" className="hover:text-text" onClick={() => setList('followers')}>
                <strong className="text-text">{formatNumber(data.followers_count)}</strong> {t('profile.followers')}
              </button>
              <button type="button" className="hover:text-text" onClick={() => setList('following')}>
                <strong className="text-text">{formatNumber(data.following_count)}</strong> {t('profile.following')}
              </button>
            </>
          )}
          <span className="flex items-center gap-1">
            <CalendarDays className="h-3.5 w-3.5" />
            {t('profile.joined', { date: formatDate(data.joined_at) })}
          </span>
        </div>
      </section>

      {data.is_blocked ? (
        <div className="card flex items-center gap-2 p-4 text-sm text-muted">
          <ShieldOff className="h-4 w-4" />
          {t('profile.blocked')}
        </div>
      ) : null}

      {data.restricted ? (
        <div className="card flex flex-col items-center gap-2 p-10 text-center">
          <Lock className="h-6 w-6 text-muted" />
          <h2 className="text-sm font-semibold">{t('profile.restrictedTitle')}</h2>
          <p className="max-w-sm text-xs text-muted">{t('profile.restrictedBody')}</p>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
          <section className="card space-y-4 p-5">
            <h2 className="text-sm font-semibold">{t('settings.profile')}</h2>
            {data.bio ? <p className="whitespace-pre-line text-sm leading-relaxed">{data.bio}</p> : null}
            <dl className="grid gap-2 text-xs text-muted">
              {data.location ? (
                <div className="flex items-center gap-2">
                  <MapPin className="h-3.5 w-3.5" />
                  <span>{data.location}</span>
                </div>
              ) : null}
              {data.website ? (
                <div className="flex items-center gap-2">
                  <Link2 className="h-3.5 w-3.5" />
                  <a className="link" href={data.website} target="_blank" rel="noreferrer noopener">
                    {data.website}
                  </a>
                </div>
              ) : null}
              {data.birthday ? (
                <div className="flex items-center gap-2">
                  <CalendarDays className="h-3.5 w-3.5" />
                  <span>{formatDate(data.birthday)}</span>
                </div>
              ) : null}
              <div className="flex items-center gap-2">
                <Globe className="h-3.5 w-3.5" />
                <span>{data.is_private ? t('settings.visibilityPrivate') : t('settings.visibilityPublic')}</span>
              </div>
            </dl>
            {!data.bio && !data.location && !data.website && !data.birthday ? (
              <p className="text-xs text-muted">{t('home.profileCompletion')}: 0%</p>
            ) : null}
          </section>

          <aside className="space-y-4">
            <div className="card p-5">
              <h2 className="text-sm font-semibold">{t('profile.followers')}</h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {data.followers_count === 0 ? <p className="text-xs text-muted">{t('profile.noFollowers')}</p> : null}
                <Button size="sm" variant="secondary" onClick={() => setList('followers')}>
                  {t('profile.loadFollowers')}
                </Button>
              </div>
            </div>
            <div className="card p-5">
              <h2 className="text-sm font-semibold">{t('profile.following')}</h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {data.following_count === 0 ? <p className="text-xs text-muted">{t('profile.noFollowing')}</p> : null}
                <Button size="sm" variant="secondary" onClick={() => setList('following')}>
                  {t('profile.loadFollowing')}
                </Button>
              </div>
            </div>
            <div className="card p-5">
              <h2 className="text-sm font-semibold">{t('home.posts')}</h2>
              <div className="mt-2 flex items-center gap-2">
                <Badge tone="neutral">{formatNumber(data.posts_count)}</Badge>
                <p className="text-xs text-muted">{t('home.feedComing')}</p>
              </div>
            </div>
          </aside>
        </div>
      )}

      <Modal
        open={list !== null}
        title={list === 'followers' ? t('profile.loadFollowers') : t('profile.loadFollowing')}
        onClose={() => setList(null)}
      >
        {listQuery.isLoading ? <SkeletonCard /> : null}
        {listDenied ? (
          <EmptyState
            icon={<Lock className="h-5 w-5" />}
            title={t('profile.listUnavailable')}
            body={t('profile.listUnavailableBody')}
          />
        ) : null}
        {!listDenied && listQuery.data && listQuery.data.items.length > 0 ? (
          <div className="divide-y">
            {listQuery.data.items.map((item) => (
              <UserRow key={item.id} user={item} isSelf={item.id === me?.id} />
            ))}
          </div>
        ) : null}
        {!listDenied && listQuery.data && listQuery.data.items.length === 0 ? (
          <EmptyState title={list === 'following' ? t('profile.noFollowing') : t('profile.noFollowers')} />
        ) : null}
      </Modal>
    </div>
  );
}
