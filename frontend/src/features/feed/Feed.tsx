import { useState } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useI18n } from '@/i18n';
import { useAuth } from '@/features/auth/AuthProvider';
import type { Post } from '@/lib/types';
import { Stories } from '@/features/stories/Stories';
import { Composer } from './Composer';
import { PostCard } from './PostCard';

type Scope = 'following' | 'discover';

export function Feed() {
  const { t } = useI18n();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [scope, setScope] = useState<Scope>('following');

  const query = useInfiniteQuery({
    queryKey: ['feed', scope],
    queryFn: ({ pageParam }) => api.content.feed({ scope, cursor: pageParam ?? null, limit: 10 }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
  });

  if (!user) return null;

  const posts: Post[] = query.data?.pages.flatMap((page) => page.items) ?? [];
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['feed'] });
    // The profile counters on the same page come from their own query.
    void queryClient.invalidateQueries({ queryKey: ['public-user'] });
  };

  return (
    <section className="space-y-4">
      <Stories />
      <Composer avatarUrl={user.avatar_url} displayName={user.display_name} onCreated={refresh} />

      <div className="segmented" role="tablist">
        {(['following', 'discover'] as Scope[]).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={scope === value}
            data-active={scope === value ? 'true' : undefined}
            onClick={() => setScope(value)}
          >
            {value === 'following' ? t('feed.tabFollowing') : t('feed.tabDiscover')}
          </button>
        ))}
      </div>

      {query.isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : posts.length === 0 ? (
        <EmptyState
          title={t('feed.empty')}
          body={scope === 'following' ? t('feed.emptyFollowing') : t('feed.emptyDiscover')}
        />
      ) : (
        <div className="feed-stack">
          {posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              avatarUrl={user.avatar_url}
              displayName={user.display_name}
              onRemoved={refresh}
            />
          ))}
          {query.hasNextPage ? (
            <div className="flex justify-center">
              <Button
                variant="secondary"
                size="sm"
                loading={query.isFetchingNextPage}
                onClick={() => void query.fetchNextPage()}
              >
                {t('feed.loadMore')}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
