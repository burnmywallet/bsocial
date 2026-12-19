import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Bookmark, Globe2, Heart, Lock, MessageCircle, Trash2, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useI18n } from '@/i18n';
import { ReportDialog } from '@/features/moderation/ReportDialog';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import type { Post, ReactionKind } from '@/lib/types';
import { REACTION_GLYPHS, REACTION_KINDS } from './reactions';
import { CommentThread } from './CommentThread';

const visibilityIcon = {
  public: Globe2,
  followers: Users,
  private: Lock,
} as const;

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
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saved, setSaved] = useState(post.saved);
  const reactionCount = REACTION_KINDS.reduce((total, kind) => total + (reactionCounts[kind] ?? 0), 0);

  const react = useMutation({
    // Picking the kind you already have takes it back, so one control covers both
    // reacting and undoing without a separate toggle.
    mutationFn: (kind: ReactionKind) =>
      reaction === kind ? api.content.unreact(post.id) : api.content.react(post.id, kind),
    onSuccess: (summary) => {
      setReaction(summary.my_reaction);
      setReactionCounts(summary.reaction_counts ?? {});
      setPickerOpen(false);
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

  const hide = useMutation({
    mutationFn: () => api.content.hide(post.id),
    onSuccess: () => {
      toast.push(t('feed.hidden'), 'info');
      onRemoved(post.id);
    },
    onError: () => toast.push(t('feed.genericError'), 'error'),
  });

  const destroy = useMutation({
    mutationFn: () => api.content.remove(post.id),
    onSuccess: () => {
      toast.push(t('feed.postDeleted'), 'success');
      onRemoved(post.id);
    },
    onError: () => toast.push(t('feed.genericError'), 'error'),
  });

  const VisibilityIcon = visibilityIcon[post.visibility];

  return (
    <article className="card p-4">
      <header className="flex items-start gap-3">
        <Link to={`/u/${post.author.username}`}>
          <Avatar src={post.author.avatar_url} name={post.author.display_name} />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2">
            <Link to={`/u/${post.author.username}`} className="text-sm font-semibold hover:underline">
              {post.author.display_name}
            </Link>
            <span className="text-xs text-muted">@{post.author.username}</span>
          </div>
          {post.source ? (
            <p className="mt-0.5 text-[11px] text-muted">
              {post.source.kind === 'page' ? t('feed.inPage') : t('feed.inGroup')}{' '}
              <Link
                to={post.source.kind === 'page' ? `/pages/${post.source.slug}` : `/groups/${post.source.slug}`}
                className="font-semibold text-[color:var(--primary)] hover:underline"
              >
                {post.source.name}
              </Link>
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
            <time dateTime={post.created_at}>{formatDateTime(post.created_at)}</time>
            <span aria-hidden>·</span>
            <span className="inline-flex items-center gap-1">
              <VisibilityIcon className="h-3 w-3" />
              {t(`feed.${post.visibility}`)}
            </span>
            {post.edited_at ? <Badge tone="neutral">{t('feed.edited')}</Badge> : null}
          </div>
        </div>
        {post.can_delete ? (
          <button
            type="button"
            className="rounded-lg p-1.5 text-muted transition hover:bg-surface-2 hover:text-[color:var(--danger)]"
            aria-label={t('feed.deletePost')}
            title={t('feed.deletePost')}
            onClick={() => {
              if (window.confirm(t('feed.deleteConfirm'))) destroy.mutate();
            }}
          >
            <Trash2 className="h-4 w-4" />
          </button>
        ) : null}
      </header>

      <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed">{post.body}</p>

      {post.link_url ? (
        <a
          href={post.link_url}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="mt-3 block truncate rounded-xl border px-3 py-2 text-xs link"
        >
          {post.link_url}
        </a>
      ) : null}

      {post.media.length > 0 ? (
        <div className={cn('mt-3 grid gap-2', post.media.length > 1 ? 'grid-cols-2' : 'grid-cols-1')}>
          {post.media.map((media) => (
            <img
              key={media.id}
              src={media.url}
              alt=""
              loading="lazy"
              className="max-h-96 w-full rounded-xl object-cover"
            />
          ))}
        </div>
      ) : null}

      {reactionCount > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {REACTION_KINDS.filter((kind) => (reactionCounts[kind] ?? 0) > 0).map((kind) => (
            <span
              key={kind}
              className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs text-muted"
            >
              <span aria-hidden>{REACTION_GLYPHS[kind]}</span>
              {reactionCounts[kind]}
              <span className="sr-only">{t(`feed.reaction.${kind}`)}</span>
            </span>
          ))}
        </div>
      ) : null}

      {pickerOpen ? (
        <div
          className="mt-3 flex flex-wrap items-center gap-1 rounded-xl border bg-surface-2 p-1"
          role="group"
          aria-label={t('feed.reaction.picker')}
        >
          {REACTION_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => react.mutate(kind)}
              aria-label={t(`feed.reaction.${kind}`)}
              aria-pressed={reaction === kind}
              className={cn(
                'rounded-lg px-2 py-1 text-lg leading-none transition-transform hover:scale-110 focus-visible:scale-110',
                reaction === kind && 'bg-surface',
              )}
            >
              <span aria-hidden>{REACTION_GLYPHS[kind]}</span>
            </button>
          ))}
        </div>
      ) : null}

      <footer className="mt-3 flex flex-wrap items-center gap-1 border-t pt-2">
        <Button
          size="sm"
          variant="ghost"
          className={cn('gap-1.5', reaction && 'text-[color:var(--primary)]')}
          onClick={() => setPickerOpen((open) => !open)}
          aria-expanded={pickerOpen}
          aria-haspopup="true"
          aria-label={reaction ? t(`feed.reaction.${reaction}`) : t('feed.react')}
        >
          {reaction ? (
            <span aria-hidden className="text-base leading-none">
              {REACTION_GLYPHS[reaction]}
            </span>
          ) : (
            <Heart className="h-4 w-4" />
          )}
          {reactionCount > 0 ? reactionCount : t('feed.react')}
        </Button>
        <Button size="sm" variant="ghost" className="gap-1.5" onClick={() => setOpenComments((open) => !open)}>
          <MessageCircle className="h-4 w-4" />
          {post.comment_count > 0 ? post.comment_count : t('feed.comment')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className={cn('gap-1.5', saved && 'text-[color:var(--primary)]')}
          onClick={() => toggleSave.mutate()}
          aria-pressed={saved}
        >
          <Bookmark className={cn('h-4 w-4', saved && 'fill-current')} />
          {saved ? t('feed.saved') : t('feed.save')}
        </Button>
        <div className="ms-auto flex flex-wrap items-center gap-1">
          <ReportDialog targetType="post" targetId={post.id} label={displayName} />
          <button
            type="button"
            className="rounded-lg px-2 py-1 text-[11px] text-muted hover:bg-surface-2"
            onClick={() => hide.mutate()}
          >
            {t('feed.hide')}
          </button>
        </div>
      </footer>

      {openComments ? <CommentThread postId={post.id} avatarUrl={avatarUrl} displayName={displayName} /> : null}
    </article>
  );
}
