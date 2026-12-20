import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Play, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { Avatar } from '@/components/ui/Avatar';
import { useI18n } from '@/i18n';
import { useAuth } from '@/features/auth/AuthProvider';
import type { Story, StoryTrayItem } from '@/lib/types';
import { StoryComposer } from './StoryComposer';
import { StoryViewer } from './StoryViewer';
import { storyBackground } from './storyBackground';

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
            style={{ background: storyBackground(first?.background, page?.accent) }}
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

      {current && open ? (
        <StoryViewer
          tray={open.author}
          index={open.index}
          onIndex={(next) => setOpen({ author: open.author, index: next })}
          onClose={() => setOpen(null)}
          onSeen={(id) => markSeen.mutate(id)}
          onDelete={(id) => remove.mutate(id)}
        />
      ) : null}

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
