import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Search as SearchIcon, Users } from 'lucide-react';
import { api } from '@/lib/api';
import type { SearchSection } from '@/lib/types';
import { Avatar } from '@/components/ui/Avatar';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { PostCard } from '@/features/feed/PostCard';
import { useI18n } from '@/i18n';
import { sectionBadge } from '@/lib/search';
import { cn } from '@/lib/utils';

const SECTIONS: SearchSection[] = ['all', 'people', 'posts', 'groups', 'pages', 'reels'];

export function SearchPage() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const initial = params.get('q') ?? '';
  const [term, setTerm] = useState(initial);
  const [query, setQuery] = useState(initial);
  const section = (params.get('type') as SearchSection | null) ?? 'all';

  // Typing should not fire a request per keystroke, but the address bar stays the
  // source of truth so a result page can be linked and reloaded.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(term.trim()), 250);
    return () => clearTimeout(timer);
  }, [term]);

  useEffect(() => {
    const next = new URLSearchParams(params);
    if (query) next.set('q', query);
    else next.delete('q');
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const results = useQuery({
    queryKey: ['search', query, section],
    queryFn: () => api.search.query({ q: query, type: section, limit: 20 }),
    enabled: query.length > 0,
  });

  const data = results.data;
  const empty =
    !data ||
    (data.people.length === 0 && data.posts.length === 0 && data.groups.length === 0 && data.reels.length === 0);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="sr-only text-lg font-semibold lg:not-sr-only">{t('search.title')}</h1>
        <p className="text-sm text-muted">{t('search.subtitle')}</p>
      </div>

      <div className="relative">
        <SearchIcon className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
        <input
          autoFocus
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          placeholder={t('search.placeholder')}
          className="input ps-9"
          maxLength={100}
          dir="auto"
          aria-label={t('search.title')}
        />
      </div>

      <div className="flex flex-wrap gap-1 rounded-xl bg-surface-2 p-1" role="tablist">
        {SECTIONS.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={section === value}
            onClick={() => {
              const next = new URLSearchParams(params);
              if (value === 'all') next.delete('type');
              else next.set('type', value);
              setParams(next, { replace: true });
            }}
            className={cn(
              'rounded-lg px-3 py-1.5 text-sm font-semibold transition',
              section === value ? 'bg-surface text-text shadow-sm' : 'text-muted hover:text-text',
            )}
          >
            {t(`search.section.${value}` as const)}
            {data && sectionBadge(data.totals, value, section) !== null ? (
              <span className="ms-1 text-xs text-muted">{sectionBadge(data.totals, value, section)}</span>
            ) : null}
          </button>
        ))}
      </div>

      {!query ? (
        <EmptyState icon={<SearchIcon className="h-6 w-6" />} title={t('search.start')} body={t('search.startBody')} />
      ) : results.isLoading ? (
        <Skeleton className="h-32 w-full rounded-2xl" />
      ) : empty ? (
        <EmptyState icon={<Users className="h-6 w-6" />} title={t('search.none')} body={t('search.noneBody')} />
      ) : (
        <div className="space-y-5">
          {data && data.people.length > 0 ? (
            <section className="space-y-2">
              <h2 className="text-sm font-semibold">{t('search.section.people')}</h2>
              <ul className="divide-y rounded-2xl border bg-surface">
                {data.people.map((person) => (
                  <li key={person.id} className="flex items-center gap-3 p-3">
                    <Avatar src={person.avatar_url} name={person.display_name} size="sm" />
                    <div className="min-w-0">
                      <Link to={`/u/${person.username}`} className="truncate text-sm font-semibold">
                        {person.display_name}
                      </Link>
                      <p className="truncate text-xs text-muted"><bdi className="handle">@{person.username}</bdi></p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {data && data.groups.length > 0 ? (
            <section className="space-y-2">
              <h2 className="text-sm font-semibold">{t('search.section.groups')}</h2>
              <ul className="grid gap-2 sm:grid-cols-2">
                {data.groups.map((group) => (
                  <li key={group.id} className="rounded-2xl border bg-surface p-3">
                    <Link to={`/groups/${group.slug}`} className="text-sm font-semibold">
                      {group.name}
                    </Link>
                    <p className="text-xs text-muted">
                      {group.privacy === 'private' ? t('groups.private') : t('groups.public')} ·{' '}
                      {t('groups.members', { count: group.member_count })}
                    </p>
                    {group.description ? (
                      <p className="mt-1 line-clamp-2 text-sm text-muted" dir="auto">
                        {group.description}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {data && data.pages.length > 0 ? (
            <section className="space-y-2">
              <h2 className="text-sm font-semibold">{t('search.section.pages')}</h2>
              <ul className="grid gap-2 sm:grid-cols-2">
                {data.pages.map((page) => (
                  <li key={page.id} className="rounded-2xl border bg-surface p-3">
                    <Link to={`/pages/${page.slug}`} className="text-sm font-semibold">
                      {page.name}
                    </Link>
                    <p className="text-xs text-muted">
                      {t(`pages.category.${page.category}` as const)} ·{' '}
                      {page.follower_count === 1
                        ? t('pages.followerOne')
                        : t('pages.followers', { count: page.follower_count })}
                    </p>
                    {page.about ? (
                      <p className="mt-1 line-clamp-2 text-sm text-muted" dir="auto">
                        {page.about}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {data && data.posts.length > 0 ? (
            <section className="space-y-2">
              <h2 className="text-sm font-semibold">{t('search.section.posts')}</h2>
              <div className="space-y-3">
                {data.posts.map((post) => (
                  <PostCard
                    key={post.id}
                    post={post}
                    avatarUrl={post.author.avatar_url}
                    displayName={post.author.display_name}
                    onRemoved={() => void results.refetch()}
                  />
                ))}
              </div>
            </section>
          ) : null}

          {data && data.reels.length > 0 ? (
            <section className="space-y-2">
              <h2 className="text-sm font-semibold">{t('search.section.reels')}</h2>
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {data.reels.map((reel) => (
                  <li key={reel.id} className="overflow-hidden rounded-2xl border bg-black">
                    <Link to="/reels" className="block">
                      {/* A still poster would need a server-side frame grab; a styled tile
                          is honest and keeps the result list light. */}
                      <div className="flex h-32 items-center justify-center bg-[linear-gradient(135deg,#8b5cf6,#ff7a2f)]">
                        <span className="rounded-full bg-black/40 px-2 py-1 text-[11px] font-semibold text-white">
                          {t('search.section.reels')}
                        </span>
                      </div>
                      <p className="line-clamp-2 p-2 text-xs text-white" dir="auto">
                        {reel.caption ?? t('reels.videoLabel')}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
