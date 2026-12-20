import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Bookmark, Globe2, Lock, MessageCircle, Repeat2, Trash2, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useI18n } from '@/i18n';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import type { Post, ReactionKind } from '@/lib/types';
import { ReactionControl, ReactionGlyphs, reactionTotal } from './ReactionControl';
import { CommentThread } from './CommentThread';
import { PostOptionsMenu } from './PostOptionsMenu';
import { LinkPreviewCard } from './LinkPreviewCard';
import { StickerImage } from '@/features/stickers/StickerImage';

const visibilityIcon = {
  public: Globe2,
  followers: Users,
  private: Lock,
} as const;

function PostMedia({ media }: { media: Post['media'] }) {
  const isVideo = (item: Post['media'][number]) => (item.mime_type ?? '').startsWith('video/');

  if (media.length === 1) {
    const item = media[0];
    return (
      <div className="mt-3 overflow-hidden rounded-xl border bg-black/20">
        {isVideo(item) ? (
          <video
            src={item.url}
            poster={item.thumbnail_url ?? undefined}
            controls
            playsInline
            preload="metadata"
            className="max-h-[520px] w-full bg-black object-contain"
          />
        ) : (
          <img
            src={item.url}
            alt=""
            loading="lazy"
            width={item.width ?? undefined}
            height={item.height ?? undefined}
            style={item.width && item.height ? { aspectRatio: `${item.width} / ${item.height}` } : undefined}
            className="max-h-[560px] w-full object-cover"
          />
        )}
      </div>
    );
  }

  const tiles = media.slice(0, 4);
  const hidden = media.length - tiles.length;
  return (
    <div
      className={cn(
        'mt-3 grid gap-1.5 overflow-hidden rounded-xl',
        tiles.length === 2 ? 'grid-cols-2' : 'grid-cols-2',
      )}
    >
      {tiles.map((item, index) => (
        <div
          key={item.id}
          className={cn(
            'relative overflow-hidden bg-black/20',
            tiles.length === 3 && index === 0 ? 'row-span-2 h-full' : 'aspect-square',
          )}
        >
          {isVideo(item) ? (
            <video
              src={item.url}
              poster={item.thumbnail_url ?? undefined}
              controls
              playsInline
              preload="metadata"
              className="h-full w-full object-cover"
            />
          ) : (
            <img src={item.url} alt="" loading="lazy" className="h-full w-full object-cover" />
          )}
          {hidden > 0 && index === tiles.length - 1 ? (
            <span className="absolute inset-0 grid place-items-center bg-black/55 text-lg font-semibold text-white">
              +{hidden}
            </span>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/**
 * A hashtag or a handle is a run of latin or arabic characters with a prefix, and
 * inside an Arabic sentence the browser would otherwise put the prefix on the far
 * side ("Cairo#" instead of "#Cairo"). Isolating each one keeps it whole.
 */
const TAG_OR_HANDLE = /([#@][\p{L}\p{N}_]{1,50})/u;

function bodyParts(body: string) {
  return body.split(TAG_OR_HANDLE).map((part, index) =>
    TAG_OR_HANDLE.test(part) && part.length > 1 ? <bdi key={index}>{part}</bdi> : part,
  );
}

export function PostCard({
  post,
  avatarUrl,
  displayName,
  onRemoved,
}: {
  post: Post;
  avatarUrl: string | null;
  displayName: string;
  onRemoved: (id: string) => void;
}) {
  const { t, formatDateTime } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [openComments, setOpenComments] = useState(false);
  const [reaction, setReaction] = useState<ReactionKind | null>(post.my_reaction);
  const [reactionCounts, setReactionCounts] = useState<Partial<Record<ReactionKind, number>>>(
    post.reaction_counts ?? {},
  );
  const [saved, setSaved] = useState(post.saved);
  const reactionCount = reactionTotal(reactionCounts);

  const react = useMutation({
    // Picking the kind you already have takes it back, so one control covers both
    // reacting and undoing without a separate toggle.
    mutationFn: (kind: ReactionKind) =>
      reaction === kind ? api.content.unreact(post.id) : api.content.react(post.id, kind),
    onSuccess: (summary) => {
      setReaction(summary.my_reaction);
      setReactionCounts(summary.reaction_counts ?? {});
    },
    onError: () => toast.push(t('feed.genericError'), 'error'),
  });

  const [repostCount, setRepostCount] = useState(post.repost_count ?? 0);
  const [reposted, setReposted] = useState(post.reposted ?? false);

  // One control for both directions: carrying a post and taking it back are the same
  // decision about the same post.
  const toggleRepost = useMutation({
    mutationFn: () => (reposted ? api.content.unrepost(post.id) : api.content.repost(post.id)),
    onSuccess: (summary) => {
      setRepostCount(summary.repost_count);
      setReposted(summary.reposted);
      void queryClient.invalidateQueries({ queryKey: ['user-posts'] });
    },
    onError: () => toast.push(t('feed.genericError'), 'error'),
  });

  const toggleSave = useMutation({
    mutationFn: () => (saved ? api.content.unsave(post.id) : api.content.save(post.id)),
    onSuccess: () => {
      setSaved(!saved);
      void queryClient.invalidateQueries({ queryKey: ['feed'] });
    },
    onError: () => toast.push(t('feed.genericError'), 'error'),
  });



  const VisibilityIcon = visibilityIcon[post.visibility];

  // A repost whose original was deleted keeps its place on the profile and nothing else:
  // no text, no media, and nothing to react to. Only the way to clear it stays.
  if (post.deleted) {
    return (
      <article className="card p-4">
        {post.reposted_by ? (
          <p className="mb-2 flex items-center gap-1.5 text-meta text-muted">
            <Repeat2 className="h-3.5 w-3.5" aria-hidden />
            <span>{t('feed.repostedBy', { name: post.reposted_by.display_name })}</span>
          </p>
        ) : null}
        <div className="mt-1 flex items-center gap-2 rounded-xl border border-dashed p-4 text-sm text-muted">
          <Trash2 className="h-4 w-4 shrink-0" aria-hidden />
          <span>{t('feed.contentRemoved')}</span>
        </div>
        <footer className="mt-3 flex items-center gap-1 border-t pt-2">
          <Button
            size="sm"
            variant="ghost"
            className="gap-1.5"
            onClick={() => toggleRepost.mutate()}
            aria-label={t('feed.repostRemove')}
          >
            <Repeat2 className="h-4 w-4" />
            {t('feed.repostRemove')}
          </Button>
        </footer>
      </article>
    );
  }

  return (
    <article className="card card-interactive p-4">
      {post.reposted_by ? (
        <p className="mb-2 flex items-center gap-1.5 text-meta text-muted">
          <Repeat2 className="h-3.5 w-3.5" aria-hidden />
          <span>{t('feed.repostedBy', { name: post.reposted_by.display_name })}</span>
        </p>
      ) : null}
      <header className="flex items-start gap-3">
        <Link to={`/u/${post.author.username}`}>
          <Avatar src={post.author.avatar_url} name={post.author.display_name} />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2">
            <Link to={`/u/${post.author.username}`} className="text-body font-semibold hover:underline">
              {post.author.display_name}
            </Link>
            <span className="text-meta text-muted"><bdi className="handle">@{post.author.username}</bdi></span>
          </div>
          {post.source ? (
            <p className="mt-0.5 text-[11px] text-muted">
              {post.source.kind === 'page' ? t('feed.inPage') : t('feed.inGroup')}{' '}
              <Link
                to={post.source.kind === 'page' ? `/pages/${post.source.slug}` : `/groups/${post.source.slug}`}
                className="font-semibold text-[color:var(--primary-text)] hover:underline"
              >
                {post.source.name}
              </Link>
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
            <Link to={`/p/${post.id}`} className="hover:underline" title={t('feed.permalink')}>
              <time dateTime={post.created_at}>{formatDateTime(post.created_at)}</time>
            </Link>
            <span aria-hidden>·</span>
            <span className="inline-flex items-center gap-1">
              <VisibilityIcon className="h-3 w-3" />
              {t(`feed.${post.visibility}`)}
            </span>
            {post.edited_at ? <Badge tone="neutral">{t('feed.edited')}</Badge> : null}
          </div>
        </div>
        <PostOptionsMenu
          post={post}
          displayName={displayName}
          saved={saved}
          onSavedChange={setSaved}
          onRemoved={onRemoved}
        />
      </header>

      <p dir="auto" className="mt-3 whitespace-pre-wrap break-words text-body-lg">{bodyParts(post.body)}</p>

      {post.link_url ? <LinkPreviewCard url={post.link_url} /> : null}

      {post.media.length > 0 ? <PostMedia media={post.media} /> : null}

      {reactionCount > 0 || post.comment_count > 0 ? (
        <div className="mt-3 flex items-center gap-2 text-meta text-muted">
          {reactionCount > 0 ? (
            <span className="inline-flex items-center gap-1">
              <ReactionGlyphs counts={reactionCounts} labelled />
              {reactionCount}
              <span className="sr-only">{t('feed.reactionsLabel')}</span>
            </span>
          ) : null}
          {reactionCount > 0 && post.comment_count > 0 ? <span aria-hidden>·</span> : null}
          {post.comment_count > 0 ? (
            <button
              type="button"
              className="hover:underline"
              onClick={() => setOpenComments(true)}
            >
              {post.comment_count === 1
                ? t('feed.commentOne')
                : t('feed.commentsCount', { count: post.comment_count })}
            </button>
          ) : null}
        </div>
      ) : null}

      {post.sticker ? (
        <div className="mt-3">
          <StickerImage sticker={post.sticker} />
        </div>
      ) : null}

      <footer className="mt-3 flex flex-wrap items-center gap-1 border-t pt-2">
        <ReactionControl
          reaction={reaction}
          counts={reactionCounts}
          onPick={(kind) => react.mutateAsync(kind)}
        />
        <Button size="sm" variant="ghost" className="gap-1.5" onClick={() => setOpenComments((open) => !open)}>
          <MessageCircle className="h-4 w-4" />
          {post.comment_count > 0 ? post.comment_count : t('feed.comment')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className={cn('gap-1.5', reposted && 'text-[color:var(--primary-text)]')}
          onClick={() => toggleRepost.mutate()}
          aria-pressed={reposted}
          aria-label={reposted ? t('feed.repostRemove') : t('feed.repost')}
        >
          <Repeat2 className={cn('h-4 w-4', reposted && 'stroke-[2.5]')} />
          {repostCount > 0 ? repostCount : t('feed.repost')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className={cn('gap-1.5', saved && 'text-[color:var(--primary-text)]')}
          onClick={() => toggleSave.mutate()}
          aria-pressed={saved}
        >
          <Bookmark className={cn('h-4 w-4', saved && 'fill-current')} />
          {saved ? t('feed.saved') : t('feed.save')}
        </Button>
      </footer>

      {openComments ? <CommentThread postId={post.id} avatarUrl={avatarUrl} displayName={displayName} /> : null}
    </article>
  );
}
