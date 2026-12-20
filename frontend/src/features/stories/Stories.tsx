import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Play, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useI18n } from '@/i18n';
import { useAuth } from '@/features/auth/AuthProvider';
import type { Story, StoryTrayItem } from '@/lib/types';
import { StoryComposer } from './StoryComposer';

/**
 * One tile in the story tray.
 *
 * The picture is the story itself, not the author's avatar: a tile you cannot read before
 * tapping is a blind tap. A video story shows its first frame with a play badge, a text
 * story shows its own background and words, and the owner is a small badge on the corner
 * plus the name underneath. A seen story keeps the picture and dims.
 *
 * The owner is a person or a page: a page's story belongs to the page, so the tile shows
 * the page's name and picture and links nowhere else.
 */
function StoryTile({
  item,
  onOpen,
  withAdd = false,
}: {
  item: StoryTrayItem;
  onOpen: () => void;
  withAdd?: boolean;
}) {
  const { t } = useI18n();
  const yourStory = t('stories.yourStory');
  const first = item.stories.find((story) => !story.seen) ?? item.stories[0];
  const media = first?.media ?? null;
  const isVideo = media !== null && media.width === null;
  const page = item.page ?? null;
  const name = page ? page.name : (item.author?.display_name ?? '');
  const avatarUrl = page ? (page.avatar?.url ?? null) : (item.author?.avatar_url ?? null);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex w-20 shrink-0 flex-col items-center gap-1"
    >
      <span
        className={`relative block h-28 w-20 overflow-hidden rounded-2xl border-2 transition-transform group-hover:scale-[1.03] ${
          item.all_seen ? 'border-[color:var(--border)]' : 'border-[color:var(--primary)]'
        }`}
      >
        {media && !isVideo ? (
          <img src={media.url} alt="" className="h-full w-full object-cover" loading="lazy" />
        ) : media && isVideo ? (
          <>
            <video src={media.url} muted playsInline preload="metadata" className="h-full w-full object-cover" />
            <span className="absolute inset-0 grid place-items-center text-white/90">
              <Play className="h-6 w-6 drop-shadow" />
            </span>
          </>
        ) : (
          <span
            className="flex h-full w-full items-center justify-center overflow-hidden p-1.5 text-center text-[10px] leading-tight text-white"
            style={{ background: first?.background ?? page?.accent ?? 'var(--gradient)' }}
          >
            <span className="line-clamp-4" dir="auto">
              {first?.body ?? ''}
            </span>
          </span>
        )}
        {item.all_seen ? <span className="absolute inset-0 bg-black/35" aria-hidden /> : null}
        {withAdd ? (
          <span className="absolute start-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-[color:var(--primary)] text-white">
            <Plus className="h-3 w-3" />
          </span>
        ) : null}
        <span className="absolute -end-1 -bottom-1 rounded-full ring-2 ring-[color:var(--surface)]">
          {page ? (
            <span
              className="grid h-7 w-7 place-items-center overflow-hidden rounded-full text-[11px] font-bold text-white"
              style={{ backgroundColor: page.accent }}
            >
              {avatarUrl ? (
                <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                page.name.slice(0, 1).toUpperCase()
              )}
            </span>
          ) : (
            <Avatar src={avatarUrl} name={name} size="sm" />
          )}
        </span>
      </span>
      <span className="w-20 truncate text-center text-[11px] text-muted">{withAdd ? yourStory : name}</span>
    </button>
  );
}

export function Stories() {
  const { t } = useI18n();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<{ author: StoryTrayItem; index: number } | null>(null);
  const [creating, setCreating] = useState(false);

  const tray = useQuery({ queryKey: ['stories'], queryFn: () => api.stories.tray(), enabled: Boolean(user) });

  const markSeen = useMutation({
    mutationFn: (id: string) => api.stories.view(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['stories'] }),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.stories.remove(id),
    onSuccess: () => {
      setOpen(null);
      void queryClient.invalidateQueries({ queryKey: ['stories'] });
    },
  });

  if (!user) return null;
  const items = tray.data?.items ?? [];
  const mine = items.find((item) => !item.page && item.author?.id === user.id);
  const others = items.filter((item) => item !== mine);
  const current: Story | undefined = open ? open.author.stories[open.index] : undefined;

  return (
    <section className="card overflow-hidden p-4">
      <h2 className="text-sm font-semibold">{t('stories.title')}</h2>
      <div className="momentum no-scrollbar -mx-4 mt-3 flex gap-3 overflow-x-auto px-4 pb-1">
        {mine ? (
          <StoryTile
            item={mine}
            withAdd
            onOpen={() => {
              setOpen({ author: mine, index: 0 });
              const first = mine.stories.find((story) => !story.seen);
              if (first) markSeen.mutate(first.id);
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="flex w-20 shrink-0 flex-col items-center gap-1"
          >
            <span className="relative grid h-28 w-20 place-items-center rounded-2xl border-2 border-dashed border-[color:var(--border)]">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[color:var(--primary)] text-white">
                <Plus className="h-4 w-4" />
              </span>
            </span>
            <span className="w-20 truncate text-center text-[11px] text-muted">{t('stories.yourStory')}</span>
          </button>
        )}

        {others.map((item) => (
          <StoryTile
            key={item.page ? `page:${item.page.id}` : `user:${item.author?.id ?? 'unknown'}`}
            item={item}
            onOpen={() => {
              setOpen({ author: item, index: 0 });
              const first = item.stories.find((story) => !story.seen) ?? item.stories[0];
              if (first && !first.seen) markSeen.mutate(first.id);
            }}
          />
        ))}

        {items.length === 0 ? <p className="self-center text-xs text-muted">{t('stories.empty')}</p> : null}
      </div>

      <Modal open={Boolean(current)} onClose={() => setOpen(null)} title={open?.author.page?.name ?? open?.author.author?.display_name ?? ''}>
        {current ? (
          <div className="space-y-3">
            <div
              className="flex max-h-[55vh] min-h-[220px] items-center justify-center overflow-hidden rounded-2xl"
              style={{ background: current.background ?? open?.author.page?.accent ?? 'var(--gradient)' }}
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
            {open?.author.page ? (
              <Link to={`/pages/${open.author.page.slug}`} className="link text-xs">
                {t('stories.visitPage', { name: open.author.page.name })}
              </Link>
            ) : null}
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted">
                {current.can_delete ? t('stories.viewers', { count: current.view_count }) : null}
              </span>
              <div className="flex items-center gap-1">
                {/* `can_delete` is the server's own answer, so a page's follower is never
                    offered a button the server would refuse. */}
                {current.can_delete ? (
                  <Button size="sm" variant="ghost" onClick={() => remove.mutate(current.id)}>
                    {t('stories.delete')}
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={open!.index === 0}
                  onClick={() => setOpen({ author: open!.author, index: open!.index - 1 })}
                >
                  <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={open!.index >= open!.author.stories.length - 1}
                  onClick={() => {
                    const next = open!.index + 1;
                    setOpen({ author: open!.author, index: next });
                    const story = open!.author.stories[next];
                    if (story && !story.seen) markSeen.mutate(story.id);
                  }}
                >
                  <ChevronRight className="h-4 w-4 rtl:rotate-180" />
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>

      <StoryComposer
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={() => {
          setCreating(false);
          void queryClient.invalidateQueries({ queryKey: ['stories'] });
        }}
      />
    </section>
  );
}
