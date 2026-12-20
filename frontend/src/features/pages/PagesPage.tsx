import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { BarChart3, ChevronLeft, ChevronRight, Plus, UserMinus, Users } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import type { PageCategory, SocialPage, Story } from '@/lib/types';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { ClickableCard } from '@/components/ui/ClickableCard';
import { useContextMenu, useLongPress } from '@/components/ui/ContextMenu';
import { usePageCommands } from '@/features/menus/entityMenus';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { PostCard } from '@/features/feed/PostCard';
import { Composer } from '@/features/feed/Composer';
import { ReelComposer } from '@/features/reels/ReelComposer';
import { StoryComposer } from '@/features/stories/StoryComposer';
import { useI18n } from '@/i18n';
import { useAuth } from '@/features/auth/AuthProvider';

const CATEGORIES: PageCategory[] = ['business', 'creator', 'personal'];

function pageGradient(page: SocialPage) {
  return { background: `linear-gradient(120deg, ${page.accent}, #ff7a2f)` };
}

function PageCard({ page }: { page: SocialPage }) {
  const { t } = useI18n();
  const contextMenu = useContextMenu();
  const commands = usePageCommands(page);
  const press = useLongPress(({ x, y }) => contextMenu.open({ groups: commands, x, y, title: page.name }));

  return (
    <div {...press}>
    <ClickableCard to={`/pages/${page.slug}`} label={page.name} className="rounded-2xl">
      <div className="h-20">
        {page.cover ? (
          <img src={page.cover.url} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="h-full w-full" style={pageGradient(page)} aria-hidden />
        )}
      </div>
      <div className="px-4 pb-4">
        <div className="relative z-10 -mt-7 flex items-end gap-3">
          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-full border-4 border-[color:var(--surface)] bg-surface-2">
            {page.avatar ? (
              <img src={page.avatar.url} alt="" className="h-full w-full object-cover" />
            ) : (
              <span
                className="grid h-full w-full place-items-center text-sm font-bold text-white"
                style={{ backgroundColor: page.accent }}
                aria-hidden
              >
                {page.name.slice(0, 1).toUpperCase()}
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1 pb-1">
            <h3 className="break-words text-sm font-semibold">{page.name}</h3>
            <p className="text-xs text-muted">
              {t(`pages.category.${page.category}` as const)} ·{' '}
              {page.follower_count === 1 ? t('pages.followerOne') : t('pages.followers', { count: page.follower_count })}
            </p>
          </div>
        </div>
        {page.about ? (
          <p className="mt-2 line-clamp-2 text-sm text-muted" dir="auto">
            {page.about}
          </p>
        ) : null}
        <div className="mt-3">
          <Link to={`/pages/${page.slug}`} className="btn btn-secondary btn-sm relative z-20">
            {page.can_manage ? t('pages.manage') : t('pages.open')}
          </Link>
        </div>
      </div>
    </ClickableCard>
    </div>
  );
}

export function PagesPage() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<PageCategory | 'all'>('all');
  const [creating, setCreating] = useState(false);

  const pages = useQuery({
    queryKey: ['pages', query, category],
    queryFn: () => api.pages.list({ q: query || undefined, category: category === 'all' ? undefined : category }),
  });

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="sr-only text-xl font-bold lg:not-sr-only">{t('pages.title')}</h1>
          <p className="mt-1 text-sm text-muted">{t('pages.subtitle')}</p>
        </div>
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" />
          {t('pages.create')}
        </Button>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <input
          className="input max-w-xs"
          placeholder={t('pages.searchPlaceholder')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          maxLength={80}
          dir="auto"
        />
        <div className="flex gap-1">
          <button
            type="button"
            className={`btn btn-sm ${category === 'all' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setCategory('all')}
          >
            {t('pages.allCategories')}
          </button>
          {CATEGORIES.map((value) => (
            <button
              key={value}
              type="button"
              className={`btn btn-sm ${category === value ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setCategory(value)}
            >
              {t(`pages.category.${value}` as const)}
            </button>
          ))}
        </div>
      </div>

      {pages.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : (pages.data?.items.length ?? 0) === 0 ? (
        <EmptyState
          title={t('pages.empty')}
          body={t('pages.emptyBody')}
          action={
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus className="h-4 w-4" />
              {t('pages.create')}
            </Button>
          }
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {pages.data!.items.map((page) => (
            <PageCard key={page.id} page={page} />
          ))}
        </div>
      )}

      <CreatePageModal
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(page) => {
          setCreating(false);
          toast.push(t('pages.created'), 'success');
          void queryClient.invalidateQueries({ queryKey: ['pages'] });
          window.location.assign(`/pages/${page.slug}`);
        }}
      />
    </div>
  );
}

function CreatePageModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (page: SocialPage) => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [name, setName] = useState('');
  const [category, setCategory] = useState<PageCategory>('business');
  const [about, setAbout] = useState('');

  const create = useMutation({
    mutationFn: () => api.pages.create({ name, category, about: about || null }),
    onSuccess: onCreated,
    onError: (error) => toast.push(error instanceof ApiError ? error.message : t('pages.error'), 'error'),
  });

  return (
    <Modal open={open} onClose={onClose} title={t('pages.create')}>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) return;
          create.mutate();
        }}
      >
        <label className="block text-xs font-semibold text-muted">
          {t('pages.name')}
          <input
            className="input mt-1"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={120}
            dir="auto"
            required
          />
        </label>
        <label className="block text-xs font-semibold text-muted">
          {t('pages.categoryLabel')}
          <select
            className="input mt-1"
            value={category}
            onChange={(event) => setCategory(event.target.value as PageCategory)}
          >
            {CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {t(`pages.category.${value}` as const)}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-semibold text-muted">
          {t('pages.about')}
          <textarea
            className="input mt-1 min-h-[80px]"
            value={about}
            onChange={(event) => setAbout(event.target.value)}
            maxLength={2000}
            dir="auto"
          />
        </label>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" size="sm" loading={create.isPending} disabled={!name.trim()}>
            {t('pages.create')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

type PublishKind = 'post' | 'story' | 'reel';

export function PageDetailPage() {
  const { slug = '' } = useParams();
  const { t, formatDateTime } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [publishKind, setPublishKind] = useState<PublishKind>('post');
  const [openStory, setOpenStory] = useState<number | null>(null);

  const pageQuery = useQuery({ queryKey: ['page', slug], queryFn: () => api.pages.bySlug(slug) });
  const page = pageQuery.data;
  const posts = useQuery({
    queryKey: ['page-posts', page?.id],
    queryFn: () => api.pages.posts(page!.id),
    enabled: Boolean(page?.id),
  });
  const stories = useQuery({
    queryKey: ['page-stories', page?.id],
    queryFn: () => api.pages.stories(page!.id),
    enabled: Boolean(page?.id),
  });
  const reels = useQuery({
    queryKey: ['page-reels', page?.id],
    queryFn: () => api.pages.reels(page!.id),
    enabled: Boolean(page?.id),
  });
  const analytics = useQuery({
    queryKey: ['page-analytics', page?.id],
    queryFn: () => api.pages.analytics(page!.id),
    enabled: Boolean(page?.can_manage),
  });
  const team = useQuery({
    queryKey: ['page-team', page?.id],
    queryFn: () => api.pages.team(page!.id),
    enabled: Boolean(page?.can_manage),
  });

  const follow = useMutation({
    mutationFn: () => (page?.is_following ? api.pages.unfollow(page.id) : api.pages.follow(page!.id)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['page', slug] });
      void queryClient.invalidateQueries({ queryKey: ['pages'] });
    },
    onError: (error) => toast.push(error instanceof ApiError ? error.message : t('pages.error'), 'error'),
  });

  // Whatever a page publishes moves the same counters, so one refresh covers all three.
  const published = () => {
    for (const key of ['page-posts', 'page-stories', 'page-reels', 'page-analytics']) {
      void queryClient.invalidateQueries({ queryKey: [key, page?.id] });
    }
    void queryClient.invalidateQueries({ queryKey: ['page', slug] });
    void queryClient.invalidateQueries({ queryKey: ['pages'] });
  };

  const setAudience = useMutation({
    mutationFn: (privacy: 'public' | 'followers') => api.pages.update(page!.id, { privacy }),
    onSuccess: () => {
      toast.push(t('pages.audienceSaved'), 'success');
      void queryClient.invalidateQueries({ queryKey: ['page', slug] });
      void queryClient.invalidateQueries({ queryKey: ['pages'] });
      // The page's own lists come from the server, so they have to be asked again.
      published();
    },
    onError: (error) => toast.push(error instanceof ApiError ? error.message : t('pages.error'), 'error'),
  });

  const removeReel = useMutation({
    mutationFn: (reelId: string) => api.reels.remove(reelId),
    onSuccess: published,
    onError: (error) => toast.push(error instanceof ApiError ? error.message : t('pages.error'), 'error'),
  });

  const removeMember = useMutation({
    mutationFn: (memberId: string) => api.pages.removeMember(page!.id, memberId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['page-team', page?.id] });
      void queryClient.invalidateQueries({ queryKey: ['page', slug] });
    },
    onError: (error) => toast.push(error instanceof ApiError ? error.message : t('pages.error'), 'error'),
  });

  if (pageQuery.isLoading) return <Skeleton className="h-40 w-full rounded-2xl" />;
  if (!page) {
    return <EmptyState title={t('pages.notFound')} body={t('pages.notFoundBody')} />;
  }

  const changeImage = async (kind: 'avatar' | 'cover', file: File) => {
    try {
      const media = await api.content.uploadAttachment(file);
      await api.pages.update(page.id, kind === 'avatar' ? { avatar_id: media.id } : { cover_id: media.id });
      toast.push(t(kind === 'avatar' ? 'pages.photoSaved' : 'pages.coverSaved'), 'success');
      void queryClient.invalidateQueries({ queryKey: ['page', slug] });
      void queryClient.invalidateQueries({ queryKey: ['pages'] });
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : t('pages.error'), 'error');
    }
  };

  const isOwner = page.my_role === 'owner';

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border bg-surface">
        <div className="relative h-40 overflow-hidden rounded-t-2xl sm:h-56">
          {page.cover ? (
            <img src={page.cover.url} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="h-full w-full" style={pageGradient(page)} aria-hidden />
          )}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/55 to-transparent" />
          {page.can_manage ? (
            <label className="absolute end-3 top-3 cursor-pointer rounded-full bg-black/50 px-3 py-1.5 text-[11px] font-semibold text-white backdrop-blur">
              {t('pages.changeCover')}
              <input
                type="file"
                aria-hidden="true"
                accept="image/*"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void changeImage('cover', file);
                  event.target.value = '';
                }}
              />
            </label>
          ) : null}
        </div>
        <div className="px-5 pb-4">
          <div className="flex flex-wrap items-end gap-4">
            <div className="relative z-10 -mt-10 h-20 w-20 shrink-0 overflow-hidden rounded-full border-4 border-[color:var(--surface)] bg-surface-2 sm:-mt-12 sm:h-24 sm:w-24">
              {page.avatar ? (
                <img src={page.avatar.url} alt="" className="h-full w-full object-cover" />
              ) : (
                <span
                  className="grid h-full w-full place-items-center text-xl font-bold text-white"
                  style={{ backgroundColor: page.accent }}
                  aria-hidden
                >
                  {page.name.slice(0, 1).toUpperCase()}
                </span>
              )}
              {page.can_manage ? (
                <label className="absolute inset-0 grid cursor-pointer place-items-center bg-black/45 text-[10px] font-semibold text-white opacity-0 transition-opacity hover:opacity-100">
                  {t('pages.changePhoto')}
                  <input
                    type="file"
                    aria-hidden="true"
                    accept="image/*"
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void changeImage('avatar', file);
                      event.target.value = '';
                    }}
                  />
                </label>
              ) : null}
            </div>
            <div className="min-w-0 flex-1 pb-1 pt-2">
              <h1 className="break-words text-xl font-bold sm:truncate">
                {page.name}
              </h1>
              <p className="mt-0.5 text-xs text-muted">
                {t(`pages.category.${page.category}` as const)} ·{' '}
                {page.follower_count === 1
                  ? t('pages.followerOne')
                  : t('pages.followers', { count: page.follower_count })}{' '}
                · {page.post_count === 1 ? t('pages.postOne') : t('pages.posts', { count: page.post_count })}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-3 text-xs">
                {page.website ? (
                  <a className="link" href={page.website} target="_blank" rel="noreferrer noopener">
                    {page.website}
                  </a>
                ) : null}
                {page.location ? <span className="text-muted">{page.location}</span> : null}
              </div>
            </div>
            <div className="flex w-full items-center gap-2 pb-1 sm:w-auto">
              {page.my_role ? (
                <span className="rounded-full border px-2 py-1 text-[11px] font-semibold text-muted">
                  {t(`pages.role.${page.my_role}` as const)}
                </span>
              ) : (
                <Button size="sm" onClick={() => follow.mutate()} loading={follow.isPending}>
                  <Users className="h-4 w-4" />
                  {t('pages.follow')}
                </Button>
              )}
              {page.is_following && page.my_role === 'member' ? (
                <Button size="sm" variant="secondary" onClick={() => follow.mutate()} loading={follow.isPending}>
                  <UserMinus className="h-4 w-4" />
                  {t('pages.unfollow')}
                </Button>
              ) : null}
            </div>
          </div>
          {page.about ? (
            <p className="mt-3 max-w-2xl text-sm text-muted" dir="auto">
              {page.about}
            </p>
          ) : null}
        </div>
      </section>

      {page.can_post ? (
        <section className="card p-4">
          <div className="flex gap-1 rounded-xl bg-surface-2 p-1" role="tablist" aria-label={t('pages.publishTitle')}>
            {(['post', 'story', 'reel'] as PublishKind[]).map((kind) => (
              <button
                key={kind}
                type="button"
                role="tab"
                aria-selected={publishKind === kind}
                className={
                  publishKind === kind
                    ? 'flex-1 rounded-lg bg-[var(--bg)] px-3 py-1.5 text-xs font-semibold shadow-sm'
                    : 'flex-1 rounded-lg px-3 py-1.5 text-xs text-muted'
                }
                onClick={() => setPublishKind(kind)}
              >
                {kind === 'post' ? t('pages.postTab') : kind === 'story' ? t('pages.storyTab') : t('pages.reelTab')}
              </button>
            ))}
          </div>
          <div className="mt-3">
            {publishKind === 'post' ? (
              <Composer
                avatarUrl={page.avatar?.url ?? null}
                displayName={page.name}
                onCreated={published}
                pageId={page.id}
                pageAudience={page.privacy}
                variant="plain"
                placeholder={t('pages.composerPlaceholder')}
              />
            ) : publishKind === 'story' ? (
              <StoryComposer inline pageId={page.id} pageAudience={page.privacy} onCreated={published} />
            ) : (
              <ReelComposer inline pageId={page.id} pageAudience={page.privacy} onCreated={published} />
            )}
          </div>
        </section>
      ) : null}

      {(stories.data?.items.length ?? 0) > 0 ? (
        <section className="card p-4">
          <h2 className="text-sm font-semibold">{t('pages.storiesTitle')}</h2>
          <div className="mt-3 flex gap-3 overflow-x-auto pb-1">
            {(stories.data?.items ?? []).map((story, index) => (
              <PageStoryTile key={story.id} story={story} onOpen={() => setOpenStory(index)} />
            ))}
          </div>
        </section>
      ) : null}

      <PageStoryViewer
        stories={stories.data?.items ?? []}
        index={openStory}
        accent={page.accent}
        onClose={() => setOpenStory(null)}
        onIndex={setOpenStory}
        onRemoved={() => {
          setOpenStory(null);
          published();
        }}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_320px]">
        <section className="space-y-3">
          {posts.isLoading ? <Skeleton className="h-28 w-full" /> : null}
          {(posts.data?.items.length ?? 0) === 0 && !posts.isLoading ? (
            <EmptyState
              title={page.privacy === 'followers' && !page.is_following ? t('pages.followersOnly') : t('pages.noPosts')}
              body={
                page.can_post
                  ? t('pages.noPostsOwner')
                  : page.privacy === 'followers' && !page.is_following
                    ? t('pages.followersOnlyBody')
                    : undefined
              }
            />
          ) : null}
          {posts.data?.items.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              avatarUrl={null}
              displayName={page.name}
              onRemoved={() => queryClient.invalidateQueries({ queryKey: ['page-posts', page.id] })}
            />
          ))}
        {(reels.data?.items.length ?? 0) > 0 ? (
          <section className="card p-4">
            <h2 className="text-sm font-semibold">{t('pages.reelsTitle')}</h2>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {(reels.data?.items ?? []).map((reel) => (
                <article key={reel.id} className="overflow-hidden rounded-xl border bg-black/20">
                  {reel.media ? (
                    <video
                      src={reel.media.url}
                      controls
                      playsInline
                      preload="metadata"
                      className="aspect-[9/16] w-full bg-black object-cover"
                    />
                  ) : null}
                  <div className="space-y-1 p-2">
                    {reel.caption ? (
                      <p className="line-clamp-2 text-xs" dir="auto">
                        {reel.caption}
                      </p>
                    ) : null}
                    <div className="flex items-center justify-between text-[11px] text-muted">
                      <span>
                        {reel.reaction_count} ♥ · {reel.comment_count} 💬
                      </span>
                      {reel.can_delete ? (
                        <button
                          type="button"
                          className="hover:text-[color:var(--danger)]"
                          onClick={() => removeReel.mutate(reel.id)}
                        >
                          {t('common.delete')}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        ) : null}
        </section>

        <aside className="space-y-4">
          {page.can_manage ? (
            <section className="card p-4">
              <h2 className="text-sm font-semibold">{t('pages.audience')}</h2>
              <select
                className="input mt-2"
                aria-label={t('pages.audience')}
                value={page.privacy}
                disabled={setAudience.isPending}
                onChange={(event) => setAudience.mutate(event.target.value as 'public' | 'followers')}
              >
                <option value="public">{t('pages.audiencePublic')}</option>
                <option value="followers">{t('pages.audienceFollowers')}</option>
              </select>
              <p className="mt-2 text-[11px] text-muted">
                {page.privacy === 'followers' ? t('pages.followersNote') : t('pages.publicNote')}
              </p>
            </section>
          ) : null}

          {page.can_manage ? (
            <section className="card p-4">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <BarChart3 className="h-4 w-4" />
                {t('pages.analytics')}
              </h2>
              {analytics.isLoading ? (
                <Skeleton className="mt-2 h-24 w-full" />
              ) : analytics.data ? (
                <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                  <div>
                    <dt className="text-xs text-muted">{t('pages.followersLabel')}</dt>
                    <dd className="text-lg font-bold">{analytics.data.followers}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">{t('pages.newFollowers')}</dt>
                    <dd className="text-lg font-bold">{analytics.data.new_followers_7d}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">{t('pages.reactions')}</dt>
                    <dd className="text-lg font-bold">{analytics.data.reactions}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">{t('pages.comments')}</dt>
                    <dd className="text-lg font-bold">{analytics.data.comments}</dd>
                  </div>
                </dl>
              ) : (
                <p className="mt-2 text-xs text-muted">{t('pages.error')}</p>
              )}
              {analytics.data && analytics.data.top_posts.length > 0 ? (
                <ul className="mt-3 space-y-1 border-t pt-2 text-xs">
                  {analytics.data.top_posts.map((post) => (
                    <li key={post.id} className="truncate text-muted">
                      {post.reactions} ♥ · {post.comments} 💬 — {post.body || t('pages.untitled')}
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          {page.can_manage ? (
            <section className="card p-4">
              <h2 className="text-sm font-semibold">{t('pages.team')}</h2>
              {team.data ? (
                <ul className="mt-2 space-y-2">
                  {team.data.items.map((member) => (
                    <li key={member.user.id} className="flex items-center gap-2">
                      <Avatar src={member.user.avatar_url} name={member.user.display_name} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm">{member.user.display_name}</span>
                        <span className="block text-[11px] text-muted">{t(`pages.role.${member.role}` as const)}</span>
                      </span>
                      {isOwner && member.role !== 'owner' ? (
                        <button
                          type="button"
                          className="text-[11px] link"
                          onClick={() => removeMember.mutate(member.user.id)}
                        >
                          {t('pages.remove')}
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <Skeleton className="mt-2 h-16 w-full" />
              )}
            </section>
          ) : null}

          <p className="px-1 text-[11px] text-muted">
            {t('pages.createdOn', { date: formatDateTime(page.created_at) })}
            {user ? '' : ''}
          </p>
        </aside>
      </div>
    </div>
  );
}

/** One of the page's live stories: the picture is the story, as in the tray. */
function PageStoryTile({ story, onOpen }: { story: Story; onOpen: () => void }) {
  const { t } = useI18n();
  const isVideo = story.media !== null && story.media.width === null;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={t('pages.openStory')}
      className="group flex w-20 shrink-0 flex-col items-center gap-1"
    >
      <span className="relative block h-28 w-20 overflow-hidden rounded-2xl border-2 border-[color:var(--primary)] transition-transform group-hover:scale-[1.03]">
        {story.media && !isVideo ? (
          <img src={story.media.url} alt="" className="h-full w-full object-cover" loading="lazy" />
        ) : story.media && isVideo ? (
          <video src={story.media.url} muted playsInline preload="metadata" className="h-full w-full object-cover" />
        ) : (
          <span
            className="flex h-full w-full items-center justify-center overflow-hidden p-1.5 text-center text-[10px] leading-tight text-white"
            style={{ background: story.background ?? 'var(--gradient)' }}
          >
            <span className="line-clamp-4" dir="auto">
              {story.body ?? ''}
            </span>
          </span>
        )}
      </span>
    </button>
  );
}

/** The page's story, opened from its own surface: same content, its own view count. */
function PageStoryViewer({
  stories,
  index,
  accent,
  onClose,
  onIndex,
  onRemoved,
}: {
  stories: Story[];
  index: number | null;
  accent: string;
  onClose: () => void;
  onIndex: (index: number) => void;
  onRemoved: () => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const current = index === null ? undefined : stories[index];
  const remove = useMutation({
    mutationFn: (storyId: string) => api.stories.remove(storyId),
    onSuccess: onRemoved,
    onError: (error) => toast.push(error instanceof ApiError ? error.message : t('pages.error'), 'error'),
  });

  return (
    <Modal open={Boolean(current)} onClose={onClose} title={t('pages.storiesTitle')}>
      {current ? (
        <div className="space-y-3">
          <div
            className="flex max-h-[55vh] min-h-[220px] items-center justify-center overflow-hidden rounded-2xl"
            style={{ background: current.background ?? accent }}
          >
            {current.media ? (
              current.media.width === null ? (
                <video src={current.media.url} controls className="max-h-[55vh] w-full" />
              ) : (
                <img src={current.media.url} alt="" className="max-h-[55vh] w-full object-contain" />
              )
            ) : (
              <p className="p-6 text-center text-lg font-semibold text-white">{current.body}</p>
            )}
          </div>
          {current.media && current.body ? <p className="text-sm">{current.body}</p> : null}
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted">{t('stories.viewers', { count: current.view_count })}</span>
            <div className="flex items-center gap-1">
              {current.can_delete ? (
                <Button size="sm" variant="ghost" onClick={() => remove.mutate(current.id)} loading={remove.isPending}>
                  {t('stories.delete')}
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="secondary"
                disabled={index === null || index === 0}
                onClick={() => onIndex((index ?? 0) - 1)}
              >
                <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={index === null || index >= stories.length - 1}
                onClick={() => onIndex((index ?? 0) + 1)}
              >
                <ChevronRight className="h-4 w-4 rtl:rotate-180" />
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
