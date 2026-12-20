import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { useI18n } from '@/i18n';
import { useToast } from '@/components/ui/Toast';
import { CommentReaction } from './CommentReaction';
import { useContextMenu, useLongPress } from '@/components/ui/ContextMenu';
import { useCommentCommands } from '@/features/menus/entityMenus';
import type { Comment as PostComment } from '@/lib/types';

/**
 * The long-press target around one comment.
 *
 * It is its own component because the menu hook belongs to a single comment: a hook
 * cannot be called inside the list's map.
 */
function CommentMenuTarget({
  comment,
  onRemoved,
  children,
}: {
  comment: PostComment;
  onRemoved: () => void;
  children: React.ReactNode;
}) {
  const contextMenu = useContextMenu();
  const commands = useCommentCommands(comment, { onRemoved });
  const press = useLongPress(({ x, y }) =>
    contextMenu.open({ groups: commands, x, y, title: comment.author.display_name }),
  );
  // The press stops at the comment: the post card around it has its own long-press menu,
  // and letting the event bubble opened the post's commands instead of the comment's.
  return (
    <div
      {...press}
      onPointerDown={(event) => {
        event.stopPropagation();
        press.onPointerDown(event as unknown as React.PointerEvent);
      }}
      onContextMenu={(event) => {
        event.stopPropagation();
        press.onContextMenu(event as unknown as React.MouseEvent);
      }}
    >
      {children}
    </div>
  );
}

export function CommentThread({ postId, avatarUrl, displayName }: { postId: string; avatarUrl: string | null; displayName: string }) {
  const { t, formatDateTime } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [body, setBody] = useState('');

  const comments = useQuery({
    queryKey: ['comments', postId],
    queryFn: () => api.content.comments(postId, { limit: 30 }),
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['comments', postId] });
    void queryClient.invalidateQueries({ queryKey: ['feed'] });
  };

  const add = useMutation({
    mutationFn: (text: string) => api.content.addComment(postId, text),
    onSuccess: () => {
      setBody('');
      invalidate();
    },
    onError: () => toast.push(t('feed.genericError'), 'error'),
  });

  const remove = useMutation({
    mutationFn: (commentId: string) => api.content.removeComment(commentId),
    onSuccess: invalidate,
    onError: () => toast.push(t('feed.genericError'), 'error'),
  });

  const items = comments.data?.items ?? [];
  const roots = items.filter((item) => item.parent_id === null);
  const repliesOf = (id: string) => items.filter((item) => item.parent_id === id);

  return (
    <div className="mt-4 space-y-3 border-t pt-4">
      {comments.isLoading ? <p className="text-xs text-muted">{t('common.loading')}</p> : null}
      {!comments.isLoading && items.length === 0 ? (
        <p className="text-xs text-muted">{t('feed.noComments')}</p>
      ) : null}
      <ul className="space-y-3">
        {roots.map((comment) => (
          <li key={comment.id} className="space-y-2">
            <CommentMenuTarget comment={comment} onRemoved={() => remove.mutate(comment.id)}>
            <div className="flex gap-2">
              <Avatar src={comment.author.avatar_url} name={comment.author.display_name} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="rounded-xl bg-surface-2 px-3 py-2">
                  <p className="text-xs font-semibold">{comment.author.display_name}</p>
                  <p dir="auto" className="whitespace-pre-wrap break-words text-sm">{comment.body}</p>
                </div>
                <div className="mt-1 flex items-center gap-3 text-[11px] text-muted">
                  <time dateTime={comment.created_at}>{formatDateTime(comment.created_at)}</time>
                  <CommentReaction
                    comment={comment}
                    onReacted={() => void queryClient.invalidateQueries({ queryKey: ['comments', postId] })}
                  />
                  {comment.can_delete ? (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 hover:text-[color:var(--danger)]"
                      onClick={() => remove.mutate(comment.id)}
                    >
                      <Trash2 className="h-3 w-3" />
                      {t('feed.deleteComment')}
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
            </CommentMenuTarget>
            {repliesOf(comment.id).map((reply) => (
              <div key={reply.id} className="ms-8 flex gap-2">
                <Avatar src={reply.author.avatar_url} name={reply.author.display_name} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="rounded-xl bg-surface-2 px-3 py-2">
                    <p className="text-xs font-semibold">{reply.author.display_name}</p>
                    <p className="whitespace-pre-wrap break-words text-sm">{reply.body}</p>
                  </div>
                  <div className="mt-1 flex items-center gap-3 text-[11px] text-muted">
                    <CommentReaction
                      comment={reply}
                      onReacted={() => void queryClient.invalidateQueries({ queryKey: ['comments', postId] })}
                    />
                  </div>
                </div>
              </div>
            ))}
          </li>
        ))}
      </ul>
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const text = body.trim();
          if (text) add.mutate(text);
        }}
      >
        <Avatar src={avatarUrl} name={displayName} size="sm" />
        <input
          className="input flex-1 py-1.5 text-sm"
          placeholder={t('feed.commentPlaceholder')}
          value={body}
          maxLength={2000}
          onChange={(event) => setBody(event.target.value)}
        />
        <Button type="submit" size="sm" loading={add.isPending} disabled={!body.trim()}>
          {t('feed.send')}
        </Button>
      </form>
    </div>
  );
}
