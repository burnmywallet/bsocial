import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Pause, Play, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { useContextMenu, useLongPress } from '@/components/ui/ContextMenu';
import { useReport } from '@/features/moderation/ReportProvider';
import { useI18n } from '@/i18n';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import type { MenuGroup } from '@/components/ui/ContextMenu';
import type { Story, StoryTrayItem } from '@/lib/types';
import { storyBackground } from './storyBackground';

const STORY_MS = 5000;

/**
 * A story, full screen.
 *
 * One story owns the whole screen while it is open: progress segments across the
 * top, the author, the story itself, and the actions underneath. It advances on its
 * own after five seconds, pauses while a finger is down, and moves by swipe, by tap
 * on either side, or by arrow key. With reduced motion turned on nothing advances
 * on a timer: the reader moves it.
 */
export function StoryViewer({
  tray,
  index,
  onIndex,
  onClose,
  onSeen,
  onDelete,
}: {
  tray: StoryTrayItem;
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
  onSeen: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const { t, formatDateTime } = useI18n();
  const toast = useToast();
  const report = useReport();
  const contextMenu = useContextMenu();

  const stories = tray.stories;
  const story: Story | undefined = stories[index];
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(true);
  const [progress, setProgress] = useState(0);
  const startedAt = useRef<number>(Date.now());
  // A story is reported seen once, even though the tray is refetched around it.
  const reportedSeen = useRef<Set<string>>(new Set());
  const pointerStart = useRef<{ x: number; y: number } | null>(null);

  const reducedMotion =
    typeof document !== 'undefined' && document.documentElement.dataset.reducedMotion === 'true';

  const next = useCallback(() => {
    if (index < stories.length - 1) onIndex(index + 1);
    else onClose();
  }, [index, stories.length, onIndex, onClose]);

  const previous = useCallback(() => {
    if (index > 0) onIndex(index - 1);
  }, [index, onIndex]);

  // Each story starts its own clock, and reports itself seen once.
  const storyId = story?.id;
  const alreadySeen = story?.seen ?? true;
  useEffect(() => {
    setProgress(0);
    startedAt.current = Date.now();
    if (!storyId || alreadySeen || reportedSeen.current.has(storyId)) return;
    reportedSeen.current.add(storyId);
    onSeen(storyId);
    // onSeen is intentionally not a dependency: the tray refetches after it and would
    // hand back a new function on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storyId, alreadySeen]);

  useEffect(() => {
    if (!story || paused || reducedMotion) return;
    const tick = window.setInterval(() => {
      const elapsed = Date.now() - startedAt.current;
      setProgress(Math.min(100, (elapsed / STORY_MS) * 100));
      if (elapsed >= STORY_MS) next();
    }, 60);
    return () => window.clearInterval(tick);
  }, [story, paused, reducedMotion, next]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      else if (event.key === 'ArrowRight') next();
      else if (event.key === 'ArrowLeft') previous();
      else if (event.key === ' ') {
        event.preventDefault();
        setPaused((value) => !value);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [next, previous, onClose]);

  const commands = useMemo<MenuGroup[]>(() => {
    if (!story) return [];
    return [
      {
        commands: [
          {
            id: 'mute',
            label: muted ? t('menu.unmute') : t('menu.mute'),
            icon: muted ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />,
            onSelect: () => setMuted((value) => !value),
          },
          {
            id: 'copy',
            label: t('menu.copyLink'),
            icon: <ChevronRight className="h-4 w-4" />,
            onSelect: () => {
              void navigator.clipboard?.writeText(`${window.location.origin}/u/${tray.author?.username ?? ''}`);
              toast.push(t('feed.linkCopied'), 'success');
            },
          },
        ],
      },
      {
        label: t('menu.actionsGroup'),
        commands: [
          {
            id: 'report',
            label: t('reports.report'),
            icon: <X className="h-4 w-4" />,
            onSelect: () =>
              report({ targetType: 'story', targetId: story.id, label: tray.author?.display_name ?? '' }),
          },
          ...(story.can_delete
            ? [
                {
                  id: 'delete',
                  label: t('common.delete'),
                  icon: <Trash2 className="h-4 w-4" />,
                  tone: 'danger' as const,
                  onSelect: () => onDelete(story.id),
                },
              ]
            : []),
        ],
      },
    ];
  }, [muted, onDelete, report, story, t, toast, tray.author]);

  const press = useLongPress(({ x, y }) =>
    contextMenu.open({ groups: commands, x, y, title: tray.author?.display_name ?? '' }),
  );

  if (!story) return null;

  const name = tray.page?.name ?? tray.author?.display_name ?? '';

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex flex-col bg-black"
      style={{ height: '100dvh' }}
      role="dialog"
      aria-modal="true"
      aria-label={t('stories.title')}
      onPointerDown={(event) => {
        pointerStart.current = { x: event.clientX, y: event.clientY };
        setPaused(true);
      }}
      onPointerUp={(event) => {
        setPaused(false);
        const start = pointerStart.current;
        pointerStart.current = null;
        if (!start) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) {
          if (dx < 0) next();
          else previous();
        } else if (dy > 90) {
          onClose();
        }
      }}
    >
      {/* The story itself, behind everything. */}
      <div
        className="absolute inset-0"
        style={{ background: storyBackground(story.background, tray.page?.accent) }}
      >
        {story.media ? (
          story.media.width === null ? (
            <video
              src={story.media.url}
              className="h-full w-full object-cover"
              autoPlay
              muted={muted}
              loop
              playsInline
            />
          ) : (
            <img src={story.media.url} alt="" className="h-full w-full object-cover" />
          )
        ) : (
          <div className="grid h-full place-items-center p-8">
            <p className="text-center text-2xl font-semibold leading-snug text-white" dir="auto">
              {story.body}
            </p>
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-black/70 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/75 to-transparent" />
      </div>

      {/* Progress, one segment per story. */}
      <div className="relative z-10 flex gap-1 px-3 pt-[calc(var(--safe-top)+8px)]">
        {stories.map((item, itemIndex) => (
          <span key={item.id} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/30">
            <span
              className="block h-full rounded-full bg-white transition-[width] duration-100 ease-linear"
              style={{
                width:
                  itemIndex < index ? '100%' : itemIndex > index ? '0%' : `${Math.round(progress)}%`,
              }}
            />
          </span>
        ))}
      </div>

      <div className="relative z-10 flex items-center gap-3 px-3 py-2 text-white">
        <Avatar src={tray.author?.avatar_url ?? null} name={name} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-meta font-semibold">{name}</p>
          <time className="block text-caption text-white/70" dateTime={story.created_at}>
            {formatDateTime(story.created_at)}
          </time>
        </div>
        {story.media && story.media.width === null ? (
          <button type="button" className="app-bar-btn text-white" aria-label={muted ? t('menu.unmute') : t('menu.mute')} onClick={() => setMuted((value) => !value)}>
            {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
          </button>
        ) : null}
        <button
          type="button"
          className="app-bar-btn text-white"
          aria-label={paused ? t('reels.play') : t('reels.pause')}
          onClick={() => setPaused((value) => !value)}
        >
          {paused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
        </button>
        <button type="button" className="app-bar-btn text-white" aria-label={t('common.close')} onClick={onClose}>
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Tap zones: the trailing two thirds move on, the leading third goes back. */}
      <div className="relative z-0 flex flex-1" {...press}>
        <button
          type="button"
          className="h-full w-1/3 focus-visible:outline-none"
          aria-label={t('common.back')}
          onClick={previous}
        />
        <button
          type="button"
          className="h-full w-2/3 focus-visible:outline-none"
          aria-label={t('stories.next')}
          onClick={next}
        />
      </div>

      <div className="relative z-10 flex items-center justify-between gap-3 px-4 pb-[calc(var(--safe-bottom)+14px)] pt-2 text-white">
        <span className="text-caption text-white/70">
          {story.can_delete ? t('stories.viewers', { count: story.view_count }) : null}
        </span>
        <div className="flex items-center gap-1">
          {story.can_delete ? (
            <button
              type="button"
              className="app-bar-btn text-white"
              aria-label={t('stories.delete')}
              onClick={() => onDelete(story.id)}
            >
              <Trash2 className="h-5 w-5" />
            </button>
          ) : null}
          {tray.page ? (
            <Link to={`/pages/${tray.page.slug}`} className="rounded-full bg-white/15 px-3 py-1.5 text-caption font-semibold">
              {t('stories.visitPage', { name: tray.page.name })}
            </Link>
          ) : null}
          <button
            type="button"
            className={cn('app-bar-btn text-white', index === 0 && 'opacity-30')}
            aria-label={t('common.back')}
            disabled={index === 0}
            onClick={previous}
          >
            <ChevronLeft className="h-5 w-5 rtl:rotate-180" />
          </button>
          <button
            type="button"
            className="app-bar-btn text-white"
            aria-label={t('stories.next')}
            onClick={next}
          >
            <ChevronRight className="h-5 w-5 rtl:rotate-180" />
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
