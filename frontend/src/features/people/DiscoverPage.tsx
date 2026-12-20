import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { useI18n } from '@/i18n';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { UserRow } from './UserRow';

export function DiscoverPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [term, setTerm] = useState('');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(10);

  const { data, isLoading } = useQuery({
    queryKey: ['users', query, limit],
    queryFn: () => api.users.list({ q: query || undefined, limit }),
  });

  const follow = useMutation({
    mutationFn: (username: string) => api.users.follow(username),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      push(t('discover.following'), 'success');
    },
    onError: () => push(t('common.error'), 'error'),
  });

  const unfollow = useMutation({
    mutationFn: (username: string) => api.users.unfollow(username),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: () => push(t('common.error'), 'error'),
  });

  return (
    <div className="space-y-6">
      <header>
        <h1 className="sr-only text-2xl font-bold lg:not-sr-only">{t('discover.title')}</h1>
        <p className="mt-1 text-sm text-muted">{t('discover.subtitle')}</p>
      </header>

      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setQuery(term.trim());
          setLimit(10);
        }}
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            className="input ps-9"
            placeholder={t('discover.searchPlaceholder')}
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            aria-label={t('common.search')}
          />
        </div>
        {/* Nothing to search for until something is typed, so the button says so instead of
            accepting a click that cannot change anything. */}
        <Button type="submit" disabled={!term.trim()}>
          {t('common.search')}
        </Button>
      </form>

      <div className="card divide-y px-5">
        {isLoading ? (
          <div className="space-y-3 py-4">
            {[0, 1, 2, 3].map((key) => (
              <div key={key} className="flex items-center gap-3">
                <Skeleton className="h-10 w-10 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-3 w-1/3" />
                  <Skeleton className="h-3 w-1/4" />
                </div>
              </div>
            ))}
          </div>
        ) : data && data.items.length > 0 ? (
          data.items.map((item) => (
            <UserRow
              key={item.id}
              user={item}
              isSelf={item.id === user?.id}
              onFollow={(username) => follow.mutate(username)}
              onUnfollow={(username) => unfollow.mutate(username)}
              busy={follow.isPending || unfollow.isPending}
            />
          ))
        ) : (
          <div className="py-6">
            <EmptyState icon={<Users className="h-6 w-6" />} title={t('discover.empty')} />
          </div>
        )}
      </div>

      {data?.has_more ? (
        <div className="flex justify-center">
          <Button variant="secondary" onClick={() => setLimit((value) => value + 10)}>
            {t('discover.loadMore')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
