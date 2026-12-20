import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useContextMenu, useLongPress } from '@/components/ui/ContextMenu';
import { useReelCommands } from '@/features/menus/entityMenus';
import { Link } from 'react-router-dom';
import {
  ChevronUp,
  Heart,
  MessageCircle,
  Flag,
  Pause,
  Play,
  Share2,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api } from '@/lib/api';
import type { Comment, ReactionKind, Reel } from '@/lib/types';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/features/auth/AuthProvider';
import { CommentReaction } from '@/features/feed/CommentReaction';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { ReelComposer } from './ReelComposer';

type Scope = 'discover' | 'following';

/** A page's mark on a reel: its initials, since the reel payload carries no page picture. */
function pageInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
}

export function ReelsPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [scope, setScope] = useState<Scope>('discover');
  const [tag, setTag] = useState<string | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  // Sound starts off, as it should on a feed; whatever the viewer chooses is remembered
  // for next time instead of being reset on every visit.
  const areaRef = useRef<HTMLDivElement | null>(null);
  const [areaHeight, setAreaHeight] = useState<number | null>(null);
  const [muted, setMuted] = useState(() => {
    try {
      return localStorage.getItem('bsocial:reels-muted') !== 'false';
    } catch {
      return true;
    }
  });

  const query = useInfiniteQuery({
    queryKey: ['reels', scope, tag],
    queryFn: ({ pageParam }) =>
      api.reels.feed({ scope, tag: tag ?? undefined, cursor: pageParam ?? null, limit: 6 }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
  });

  const reels: Reel[] = query.data?.pages.flatMap((page) => page.items) ?? [];

  // The space a reel may use is whatever is left under the header, the tabs and the
  // bottom bar. Measured rather than assumed, and re-measured when the window changes.
  // It re-runs when the list finishes loading: the element it measures only exists once
  // there are reels, so a mount-only effect measured nothing and every clip collapsed to
  // the height of its caption.
  useEffect(() => {
    const measure = () => {
      const element = areaRef.current;
      if (!element) return;
      // The tab bar's own height, read from the token it is drawn with, plus the
      // screen's bottom gutter. A magic offset was 60px short on a phone.
      const styles = getComputedStyle(document.documentElement);
      const tabBar = Number.parseFloat(styles.getPropertyValue('--tab-bar-h')) || 58;
      const safe = Number.parseFloat(styles.getPropertyValue('--safe-bottom')) || 0;
      const navBar = window.innerWidth < 1024 ? tabBar + safe : 0;
      const available = window.innerHeight - element.getBoundingClientRect().top - navBar - 12;
      setAreaHeight(Math.max(240, Math.round(available)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (areaRef.current) observer.observe(areaRef.current);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [query.isLoading, query.dataUpdatedAt]);


  return (
    <div className="space-y-3">
      <h1 className="sr-only text-xl font-bold lg:not-sr-only">{t('reels.title')}</h1>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 rounded-xl bg-surface-2 p-1" role="tablist">
          {(['discover', 'following'] as Scope[]).map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={scope === value}
              onClick={() => setScope(value)}
              className={cn(
                'rounded-lg px-3 py-1.5 text-sm font-semibold transition',
                scope === value ? 'bg-surface text-text shadow-sm' : 'text-muted hover:text-text',
              )}
            >
              {value === 'discover' ? t('reels.discover') : t('reels.following')}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {tag ? (
            <button type="button" onClick={() => setTag(null)} className="chip border-[color:var(--accent)] text-[color:var(--accent)]">
              #{tag}
              <X className="h-3 w-3" />
            </button>
          ) : null}
          <Button size="sm" onClick={() => setComposerOpen(true)}>
            <Upload className="h-4 w-4" />
            {t('reels.upload')}
          </Button>
        </div>
      </div>

      {/* One reel fills the scroll area exactly, so the caption and the action rail are
          always in view. The height is measured from where the list really starts: the
          header, the tab bar and the legal notice all push it down by different amounts,
          and a fixed viewport offset got that wrong on a phone. */}
      {query.isLoading ? (
        <Skeleton className="h-[70vh] w-full rounded-2xl" />
      ) : reels.length === 0 ? (
        <EmptyState
          title={t('reels.emptyTitle')}
          body={t('reels.emptyBody')}
          icon={<ChevronUp className="h-6 w-6" />}
        />
      ) : (
        <div
          ref={areaRef}
          className="reel-feed mx-auto w-full max-w-[480px] snap-y snap-mandatory overflow-y-auto lg:rounded-2xl"
          style={areaHeight ? { height: areaHeight } : undefined}
        >
          {reels.map((reel) => (
            <ReelCard
              key={reel.id}
              reel={reel}
              muted={muted}
              onToggleMute={() =>
                setMuted((value) => {
                  const next = !value;
                  try {
                    localStorage.setItem('bsocial:reels-muted', String(next));
                  } catch {
                    // A browser that refuses storage just does not remember the choice.
                  }
                  return next;
                })
              }
              onTag={setTag}
              canDelete={reel.can_delete}
              height={areaHeight}
              currentUserId={user?.id ?? null}
              onDeleted={() => void queryClient.invalidateQueries({ queryKey: ['reels'] })}
            />
          ))}
          {query.hasNextPage ? (
            <div className="flex justify-center py-4">
              <Button variant="secondary" size="sm" onClick={() => void query.fetchNextPage()} loading={query.isFetchingNextPage}>
                {t('reels.more')}
              </Button>
            </div>
          ) : null}
        </div>
      )}

      <ReelComposer
        open={composerOpen}
        onClose={() => setComposerOpen(false)}
        onCreated={() => {
          setComposerOpen(false);
          void queryClient.invalidateQueries({ queryKey: ['reels'] });
        }}
      />
    </div>
  );
}

function ReelCard({
  reel,
  muted,
  height,
  onToggleMute,
  onTag,
  canDelete,
  onDeleted,
}: {
  reel: Reel;
  muted: boolean;
  height: number | null;
  onToggleMute: () => void;
  onTag: (tag: string) => void;
  canDelete: boolean;
  currentUserId: string | null;
  onDeleted: () => void;
}) {
  const { t, formatDateTime } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const contextMenu = useContextMenu();
  const commands = useReelCommands(reel, { muted, onToggleMuted: onToggleMute, onRemoved: onDeleted });
  const press = useLongPress(({ x, y }) =>
    contextMenu.open({ groups: commands, x, y, title: reel.caption ?? reel.author.display_name }),
  );
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [body, setBody] = useState('');
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);

  // Autoplay only the reel that is actually on screen: muted, inline, and paused
  // again as soon as it scrolls away, so one clip never plays over another.
  useEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > 0.6) {
            void element.play().catch(() => undefined);
          } else {
            element.pause();
          }
        }
      },
      { threshold: [0, 0.6, 1] },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted;
  }, [muted]);

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['reels'] });

  // Tap the clip to pause it; tap again to carry on. The button under the video says the
  // same thing for anyone who cannot click the video itself.
  const togglePlayback = () => {
    const element = videoRef.current;
    if (!element) return;
    if (element.paused) {
      void element.play().catch(() => undefined);
    } else {
      element.pause();
    }
  };

  const react = useMutation({
    mutationFn: (kind: ReactionKind | null) =>
      kind ? api.reels.react(reel.id, kind) : api.reels.unreact(reel.id),
    onSuccess: invalidate,
    onError: () => toast.push(t('reels.genericError'), 'error'),
  });

  const comments = useQuery({
    queryKey: ['reel-comments', reel.id],
    queryFn: () => api.reels.comments(reel.id, { limit: 30 }),
    enabled: commentsOpen,
  });

  const addComment = useMutation({
    mutationFn: (text: string) => api.reels.addComment(reel.id, text),
    onSuccess: () => {
      setBody('');
      void queryClient.invalidateQueries({ queryKey: ['reel-comments', reel.id] });
      invalidate();
    },
    onError: () => toast.push(t('reels.genericError'), 'error'),
  });

  const share = useMutation({
    mutationFn: () => api.reels.share(reel.id),
    onSuccess: async (result) => {
      try {
        await navigator.clipboard.writeText(result.url);
        toast.push(t('reels.linkCopied'), 'success');
      } catch {
        toast.push(result.url, 'success');
      }
      invalidate();
    },
    onError: () => toast.push(t('reels.genericError'), 'error'),
  });

  const remove = useMutation({
    mutationFn: () => api.reels.remove(reel.id),
    onSuccess: () => {
      toast.push(t('reels.deleted'), 'success');
      onDeleted();
    },
    onError: () => toast.push(t('reels.genericError'), 'error'),
  });

  const liked = reel.my_reaction !== null;

  return (
    <article
      {...press}
      className="reel-stage relative snap-start overflow-hidden lg:rounded-2xl lg:border lg:shadow-xl"
      style={{ height: height ?? undefined }}
    >
      {reel.media ? (
        <>
        <video
          ref={videoRef}
          src={reel.media.url}
          poster={reel.media.thumbnail_url ?? undefined}
          className="h-full w-full cursor-pointer object-contain"
          loop
          muted={muted}
          playsInline
          preload="metadata"
          aria-label={reel.caption ?? t('reels.videoLabel')}
          onClick={togglePlayback}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onLoadedData={() => setReady(true)}
          onTimeUpdate={(event) => {
            const el = event.currentTarget;
            setProgress(el.duration > 0 ? (el.currentTime / el.duration) * 100 : 0);
          }}
        />
        <span className="reel-veil absolute inset-0" aria-hidden />
        </>
      ) : null}

      {!ready ? (
        <div className="absolute inset-0 grid place-items-center text-xs text-white/60" role="status">
          {t('reels.loading')}
        </div>
      ) : null}

      {ready && !playing ? (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <span className="grid h-16 w-16 place-items-center rounded-full bg-black/55 text-white">
            <Play className="h-7 w-7 rtl:rotate-180" />
          </span>
        </div>
      ) : null}

      <button
        type="button"
        onClick={togglePlayback}
        aria-label={playing ? t('reels.pause') : t('reels.play')}
        className="absolute end-3 top-3 grid h-9 w-9 place-items-center rounded-full bg-black/55 text-white"
      >
        {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 rtl:rotate-180" />}
      </button>

      <div
        className="absolute inset-x-0 bottom-0 h-1 bg-white/20"
        role="progressbar"
        aria-label={t('reels.progress')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress)}
      >
        <div className="h-full bg-[color:var(--accent)]" style={{ width: `${progress}%` }} />
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent p-4 pb-5">
        <div className="pointer-events-auto flex items-end justify-between gap-3">
          <div className="min-w-0 space-y-1.5 text-white">
            {reel.source?.kind === 'page' ? (
              // The page is the publisher, so the page leads and the person who pressed
              // publish is the smaller line: the same order a post's source implies.
              <>
                <Link
                  to={`/pages/${reel.source.slug}`}
                  className="flex items-center gap-2 text-sm font-semibold"
                >
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/20 text-[11px] font-bold">
                    {pageInitials(reel.source.name)}
                  </span>
                  <span className="truncate">{reel.source.name}</span>
                  <Flag className="h-3 w-3 shrink-0 opacity-70" />
                </Link>
                <Link to={`/u/${reel.author.username}`} className="text-[11px] text-white/60">
                  {t('reels.postedBy', { handle: `@${reel.author.username}` })}
                </Link>
              </>
            ) : (
              <Link to={`/u/${reel.author.username}`} className="flex items-center gap-2 text-sm font-semibold">
                <Avatar src={reel.author.avatar_url} name={reel.author.display_name} size="sm" />
                <span className="truncate">{reel.author.display_name}</span>
                <span className="text-xs font-normal text-white/60"><bdi className="handle">@{reel.author.username}</bdi></span>
              </Link>
            )}
            {reel.caption ? (
              <p className="line-clamp-3 text-sm text-white/90" dir="auto">
                {reel.caption}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-1.5">
              {reel.hashtags.map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => onTag(value)}
                  className="rounded-full bg-white/15 px-2 py-0.5 text-xs font-semibold text-white transition hover:bg-white/25"
                >
                  #{value}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-white/50">{formatDateTime(reel.created_at)}</p>
          </div>

          <div className="flex shrink-0 flex-col items-center gap-3 text-white">
            <button
              type="button"
              onClick={() => react.mutate(liked ? null : 'like')}
              aria-pressed={liked}
              aria-label={t('reels.like')}
              className="flex flex-col items-center gap-1 text-xs"
            >
              <Heart className={cn('h-7 w-7', liked && 'fill-current text-[color:var(--accent)]')} />
              <span>{reel.reaction_count}</span>
            </button>
            <button
              type="button"
              onClick={() => setCommentsOpen(true)}
              aria-label={t('reels.comments')}
              className="flex flex-col items-center gap-1 text-xs"
            >
              <MessageCircle className="h-7 w-7" />
              <span>{reel.comment_count}</span>
            </button>
            <button
              type="button"
              onClick={() => share.mutate()}
              aria-label={t('reels.share')}
              className="flex flex-col items-center gap-1 text-xs"
            >
              <Share2 className="h-7 w-7" />
              <span>{reel.share_count}</span>
            </button>
            <button type="button" onClick={onToggleMute} aria-label={muted ? t('reels.unmute') : t('reels.mute')}>
              {muted ? <VolumeX className="h-6 w-6" /> : <Volume2 className="h-6 w-6" />}
            </button>
            {canDelete ? (
              <button
                type="button"
                onClick={() => remove.mutate()}
                aria-label={t('reels.delete')}
                className="text-white/70 hover:text-white"
              >
                <Trash2 className="h-6 w-6" />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {commentsOpen ? (
        <div className="absolute inset-0 flex flex-col justify-end bg-black/50">
          <div className="max-h-[75%] overflow-y-auto rounded-t-2xl bg-surface p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold">{t('reels.comments')}</h2>
              <button type="button" onClick={() => setCommentsOpen(false)} aria-label={t('common.close')}>
                <X className="h-4 w-4" />
              </button>
            </div>
            {comments.isLoading ? (
              <Skeleton className="h-16 w-full" />
            ) : (comments.data?.items.length ?? 0) === 0 ? (
              <p className="py-4 text-sm text-muted">{t('reels.noComments')}</p>
            ) : (
              <ul className="space-y-3">
                {comments.data?.items.map((comment: Comment) => (
                  <li key={comment.id} className="flex gap-2">
                    <Avatar src={comment.author.avatar_url} name={comment.author.display_name} size="sm" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold">{comment.author.display_name}</p>
                      <p className="text-sm" dir="auto">
                        {comment.body}
                      </p>
                      <div className="mt-1 flex items-center gap-3 text-[11px] text-muted">
                        <CommentReaction
                          comment={comment}
                          onReacted={() => void queryClient.invalidateQueries({ queryKey: ['reel-comments', reel.id] })}
                        />
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <form
              className="mt-3 flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (body.trim()) addComment.mutate(body.trim());
              }}
            >
              <input
                value={body}
                onChange={(event) => setBody(event.target.value)}
                placeholder={t('reels.commentPlaceholder')}
                className="input flex-1"
                maxLength={2000}
                dir="auto"
              />
              <Button type="submit" size="sm" disabled={!body.trim()} loading={addComment.isPending}>
                {t('reels.send')}
              </Button>
            </form>
          </div>
        </div>
      ) : null}
    </article>
  );
}
