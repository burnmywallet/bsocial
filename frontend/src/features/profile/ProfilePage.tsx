import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, CalendarDays, Globe, Link2, Lock, MapPin, ShieldOff, UserMinus, UserPlus, Users } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { useI18n } from '@/i18n';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { PostCard } from '@/features/feed/PostCard';
import { cn } from '@/lib/utils';
import { Modal } from '@/components/ui/Modal';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { UserRow } from '@/features/people/UserRow';

export function ProfilePage() {
  const { username = '' } = useParams();
  const { t, tp, lang, formatDate, formatNumber } = useI18n();
  const { user: me, status } = useAuth();
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'posts' | 'photos' | 'about'>('posts');
  const [list, setList] = useState<'followers' | 'following' | null>(null);

  // The session is restored asynchronously. Asking for a profile before the access
  // token exists returns the anonymous view (no follow state, no friend state) and
  // then caches it, so wait for auth to settle and key the cache by viewer.
  const viewerKey = status === 'authenticated' ? (me?.id ?? 'unknown') : status;
  const { data, isLoading, error } = useQuery({
    queryKey: ['public-user', username, viewerKey],
    queryFn: () => api.users.get(username),
    enabled: Boolean(username) && status !== 'loading',
    retry: false,
  });

  const listQuery = useQuery({
    queryKey: ['user-list', username, list, viewerKey],
    queryFn: () => (list === 'followers' ? api.users.followers(username) : api.users.following(username)),
    enabled: Boolean(list) && status !== 'loading',
    retry: false,
  });

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['public-user', username] });
    await queryClient.invalidateQueries({ queryKey: ['user-list', username] });
    await queryClient.invalidateQueries({ queryKey: ['friends'] });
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
  const friend = useMutation<unknown, unknown, void>({
    mutationFn: () =>
      data?.friend_status === 'friends'
        ? api.friends.remove(username)
        : api.friends.send(username),
    onSuccess: () => {
      push(
        data?.friend_status === 'friends'
          ? t('friends.removed')
          : data?.friend_status === 'request_received'
            ? t('friends.accepted')
            : t('friends.sent'),
        'success',
      );
      void invalidate();
      void queryClient.invalidateQueries({ queryKey: ['friend-requests'] });
      void queryClient.invalidateQueries({ queryKey: ['friends'] });
    },
    onError: (err) => push(err instanceof ApiError ? err.message : t('common.error'), 'error'),
  });
  const block = useMutation({
    mutationFn: () => (data?.is_blocked ? api.users.unblock(username) : api.users.block(username)),
    onSuccess: invalidate,
    onError: (err) => push(err instanceof ApiError ? err.message : t('common.error'), 'error'),
  });

  const postsQuery = useQuery({
    queryKey: ['user-posts', username],
    queryFn: () => api.content.byAuthor(username),
    enabled: !data?.restricted,
  });

  if (isLoading) return <SkeletonCard />;
  if (error || !data) {
    return <EmptyState title={t('profile.notFound')} />;
  }

  const isSelf = me?.id === data.id;
  const titles = data.titles ?? [];
  const currentTitle = data.title ?? (titles.length > 0 ? titles[titles.length - 1] : null);
  const listDenied = listQuery.error instanceof ApiError && listQuery.error.status === 403;
  const cover = data.profile?.cover;
  const followLabel =
    data.follow_status === 'pending' ? t('profile.requested') : data.is_following ? t('profile.unfollow') : t('profile.follow');

  return (
    <div className="mx-auto w-full max-w-[680px] space-y-4">
      <section className="card overflow-hidden">
        <div className="relative">
          <div
            className="h-32 w-full sm:h-44"
            style={
              cover
                ? {
                    // The gradient sits under the photo, so a cover that fails to load
                    // leaves the branded band instead of an empty surface.
                    backgroundImage: `url(${cover.url}), var(--gradient)`,
                    backgroundSize: 'cover, cover',
                    backgroundPosition: 'center, center',
                  }
                : { background: 'var(--gradient)' }
            }
          />
          {!cover ? (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'radial-gradient(120% 130% at 18% 0%, rgba(255,255,255,0.30), transparent 62%)',
              }}
            />
          ) : null}
          {/* Only a photo needs the scrim: over the gradient band it would wash the
              brand colour out to the surface colour. */}
          {cover ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/45 to-transparent" />
          ) : null}
          <div className="absolute -bottom-9 start-4 sm:start-5">
            <Avatar src={data.avatar_url} name={data.display_name} size="xl" ring />
          </div>
        </div>

        <div className="px-4 pb-4 pt-11 sm:px-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="flex items-center gap-1.5 text-xl font-bold leading-tight">
                <span className="truncate">{data.display_name}</span>
                {data.profile?.verification_status === 'approved' ? (
                  <BadgeCheck className="h-4 w-4 shrink-0 text-[color:var(--primary-text)]" aria-label="verified" />
                ) : null}
                {data.is_private ? <Lock className="h-3.5 w-3.5 shrink-0 text-muted" aria-label="private" /> : null}
              </h1>
              <p className="mt-0.5 text-[13px] text-muted">
                <bdi className="handle">@{data.username}</bdi>
              </p>
              {currentTitle ? (
                <p className="mt-1.5">
                  <span className="chip border-transparent bg-[color:var(--primary)]/12 text-[color:var(--primary-text)]">
                    <span aria-hidden>✦</span>
                    <bdi>{lang === 'ar' ? currentTitle.ar : currentTitle.en}</bdi>
                  </span>
                </p>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-2">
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
                  {data.friend_status !== 'request_sent' ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={friend.isPending}
                      onClick={() => {
                        if (data.friend_status === 'friends' && !window.confirm(t('friends.removeConfirm'))) return;
                        friend.mutate();
                      }}
                    >
                      <Users className="h-3.5 w-3.5" />
                      {data.friend_status === 'friends'
                        ? t('friends.friends')
                        : data.friend_status === 'request_received'
                          ? t('friends.acceptFriend')
                          : t('friends.addFriend')}
                    </Button>
                  ) : (
                    <Button size="sm" variant="secondary" disabled>
                      {t('friends.requestSent')}
                    </Button>
                  )}
                  {/* Blocking is a heavy action; it sits as an icon so it does not
                      compete with the relationship actions, but keeps its name. */}
                  <Button
                    size="sm"
                    variant="ghost"
                    className="px-2"
                    loading={block.isPending}
                    aria-label={data.is_blocked ? t('profile.unblock') : t('profile.block')}
                    title={data.is_blocked ? t('profile.unblock') : t('profile.block')}
                    onClick={() => block.mutate()}
                  >
                    <ShieldOff className="h-4 w-4" />
                  </Button>
                </>
              ) : (
                <Link to="/login">
                  <Button size="sm">{t('profile.follow')}</Button>
                </Link>
              )}
            </div>
          </div>

          {data.bio ? (
            <p className="user-text mt-3 whitespace-pre-line text-sm leading-relaxed">{data.bio}</p>
          ) : null}

          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted">
            {data.location ? (
              <span className="flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" />
                <span dir="auto">{data.location}</span>
              </span>
            ) : null}
            {data.website ? (
              <a className="link flex items-center gap-1" href={data.website} target="_blank" rel="noreferrer noopener">
                <Link2 className="h-3.5 w-3.5" />
                <bdi>{data.website.replace(/^https?:\/\//, '')}</bdi>
              </a>
            ) : null}
            <span className="flex items-center gap-1">
              <CalendarDays className="h-3.5 w-3.5" />
              {t('profile.joined', { date: formatDate(data.joined_at) })}
            </span>
            <span className="flex items-center gap-1">
              <Globe className="h-3.5 w-3.5" />
              {data.is_private ? t('settings.visibilityPrivate') : t('settings.visibilityPublic')}
            </span>
          </div>

          <div className="mt-3.5 flex items-center gap-5 text-[13px]">
            <span>
              <strong className="text-text">{formatNumber(data.posts_count)}</strong>{' '}
              <span className="text-muted">{tp('profile.count.posts', data.posts_count)}</span>
            </span>
            {data.restricted ? (
              <span>
                <strong className="text-text">{formatNumber(data.followers_count)}</strong>{' '}
                <span className="text-muted">{tp('profile.count.followers', data.followers_count)}</span>
              </span>
            ) : (
              <button type="button" className="hover:text-text" onClick={() => setList('followers')}>
                <strong className="text-text">{formatNumber(data.followers_count)}</strong>{' '}
                <span className="text-muted">{tp('profile.count.followers', data.followers_count)}</span>
              </button>
            )}
            {data.restricted ? (
              <span>
                <strong className="text-text">{formatNumber(data.following_count)}</strong>{' '}
                <span className="text-muted">{tp('profile.count.following', data.following_count)}</span>
              </span>
            ) : (
              <button type="button" className="hover:text-text" onClick={() => setList('following')}>
                <strong className="text-text">{formatNumber(data.following_count)}</strong>{' '}
                <span className="text-muted">{tp('profile.count.following', data.following_count)}</span>
              </button>
            )}
          </div>
        </div>

        {titles.length > 0 ? (
          <div className="border-t px-4 py-3 sm:px-5">
            <h2 className="text-[13px] font-semibold text-muted">{t('profile.titles')}</h2>
            <ol className="mt-2 flex flex-wrap gap-1.5">
              {titles.map((title) => (
                <li
                  key={title.year}
                  className={cn(
                    'rounded-lg border px-2 py-1 text-[12px]',
                    title.year === currentTitle?.year
                      ? 'border-[color:var(--primary)] bg-[color:var(--primary)]/10 text-[color:var(--primary-text)]'
                      : 'text-muted',
                  )}
                  title={tp('profile.titleYear', title.year)}
                >
                  <bdi>{lang === 'ar' ? title.ar : title.en}</bdi>
                  <span className="ms-1 opacity-70">{formatNumber(title.year)}</span>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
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
        <div className="space-y-4">
            <nav className="card flex w-full overflow-hidden" role="tablist" aria-label={data.display_name}>
              {(
                [
                  ['posts', t('profile.tab.posts')],
                  ['photos', t('profile.tab.photos')],
                  ['about', t('profile.tab.about')],
                ] as [typeof tab, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  onClick={() => setTab(key)}
                  className={cn(
                    'flex-1 border-b-2 px-3 py-3 text-[13px] font-medium transition-colors hover:bg-surface-2/60',
                    tab === key
                      ? 'border-[color:var(--primary)] text-[color:var(--text)]'
                      : 'border-transparent text-muted hover:text-[color:var(--text)]',
                  )}
                >
                  {label}
                </button>
              ))}
            </nav>

            {tab === 'posts' ? (
              <section className="space-y-3">
                {postsQuery.isLoading ? <SkeletonCard /> : null}
                {!postsQuery.isLoading && (postsQuery.data?.items.length ?? 0) === 0 ? (
                  <EmptyState title={t('profile.noPosts')} body={t('profile.noPostsBody')} />
                ) : null}
                {postsQuery.data?.items.map((item) => (
                  <PostCard
                    key={item.id}
                    post={item}
                    avatarUrl={data.avatar_url}
                    displayName={data.display_name}
                    onRemoved={() => void postsQuery.refetch()}
                  />
                ))}
              </section>
            ) : null}

            {tab === 'photos' ? (
              <section className="card p-4">
                {(postsQuery.data?.items.flatMap((item) => item.media) ?? []).length === 0 ? (
                  <EmptyState title={t('profile.noPhotos')} body={t('profile.noPhotosBody')} />
                ) : (
                  <div className="grid grid-cols-3 gap-1.5">
                    {postsQuery.data?.items
                      .flatMap((item) => item.media)
                      .filter((media) => (media.mime_type ?? 'image/').startsWith('image/'))
                      .map((media) => (
                        <a
                          key={media.id}
                          href={media.url}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="block aspect-square overflow-hidden rounded-lg bg-surface-2"
                        >
                          <img src={media.thumbnail_url ?? media.url} alt="" loading="lazy" className="h-full w-full object-cover" />
                        </a>
                      ))}
                  </div>
                )}
              </section>
            ) : null}

            {tab === 'about' ? (
              <section className="card space-y-4 p-5">
                <h2 className="text-sm font-semibold">{t('profile.tab.about')}</h2>
                {data.bio ? <p dir="auto" className="whitespace-pre-line text-sm leading-relaxed">{data.bio}</p> : null}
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
            ) : null}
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
