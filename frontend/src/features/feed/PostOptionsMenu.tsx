import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Bookmark,
  EyeOff,
  Link2,
  Lock,
  MoreHorizontal,
  Pencil,
  Trash2,
  Users,
  Globe2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { errorMessage } from '@/core';
import { useI18n } from '@/i18n';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { ReportDialog } from '@/features/moderation/ReportDialog';
import { cn } from '@/lib/utils';
import type { Post, Visibility } from '@/lib/types';

/**
 * Everything you can do to a post, in one place.
 *
 * Each entry is a real action with a real endpoint behind it: nothing here is
 * decorative, and an action that cannot work for this viewer is not shown at all.
 */
export function PostOptionsMenu({
  post,
  displayName,
  saved,
  onSavedChange,
  onRemoved,
}: {
  post: Post;
  displayName: string;
  saved: boolean;
  onSavedChange: (value: boolean) => void;
  onRemoved: (id: string) => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [audience, setAudience] = useState(false);
  const [draft, setDraft] = useState(post.body);
  const [visibility, setVisibility] = useState<Visibility>(post.visibility);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    function onPointerDown(event: MouseEvent | TouchEvent) {
      const target = event.target as Node | null;
      if (!target) return;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    }
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [open]);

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

  const save = useMutation({
    mutationFn: () => (saved ? api.content.unsave(post.id) : api.content.save(post.id)),
    onSuccess: () => {
      onSavedChange(!saved);
      toast.push(saved ? t('feed.unsaved') : t('feed.savedToast'), 'success');
      void queryClient.invalidateQueries({ queryKey: ['saved'] });
    },
    onError: () => toast.push(t('feed.genericError'), 'error'),
  });

  const update = useMutation({
    mutationFn: (input: { body?: string; visibility?: Visibility }) => api.content.update(post.id, input),
    onSuccess: () => {
      toast.push(t('feed.postUpdated'), 'success');
      setEditing(false);
      setAudience(false);
      void queryClient.invalidateQueries({ queryKey: ['feed'] });
      void queryClient.invalidateQueries({ queryKey: ['user-posts'] });
    },
    onError: (error) => toast.push(errorMessage(error, t, 'feed.genericError'), 'error'),
  });

  const copyLink = async () => {
    const url = `${window.location.origin}/p/${post.id}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.push(t('feed.linkCopied'), 'success');
    } catch {
      // Clipboard access can be refused; a prompt with the link is still useful.
      window.prompt(t('feed.copyLinkManually'), url);
    }
    setOpen(false);
  };

  const item = 'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-sm hover:bg-surface-2';

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        className="rounded-lg p-1.5 text-muted transition hover:bg-surface-2 hover:text-[color:var(--text)]"
        aria-label={t('feed.moreOptions')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>

      {open ? (
        <div
          ref={menuRef}
          role="menu"
          className="absolute end-0 top-full z-20 mt-1 w-56 overflow-hidden rounded-xl border bg-surface-2 p-1 shadow-card"
        >
          <button type="button" role="menuitem" className={item} onClick={copyLink}>
            <Link2 className="h-4 w-4" />
            {t('feed.copyLink')}
          </button>
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={() => {
              save.mutate();
              setOpen(false);
            }}
          >
            <Bookmark className={cn('h-4 w-4', saved && 'fill-current')} />
            {saved ? t('feed.unsave') : t('feed.save')}
          </button>
          {post.can_delete ? (
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                setDraft(post.body);
                setEditing(true);
                setOpen(false);
              }}
            >
              <Pencil className="h-4 w-4" />
              {t('feed.editPost')}
            </button>
          ) : null}
          {post.can_delete ? (
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                setVisibility(post.visibility);
                setAudience(true);
                setOpen(false);
              }}
            >
              {post.visibility === 'public' ? (
                <Globe2 className="h-4 w-4" />
              ) : post.visibility === 'followers' ? (
                <Users className="h-4 w-4" />
              ) : (
                <Lock className="h-4 w-4" />
              )}
              {t('feed.changeAudience')}
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={() => {
              hide.mutate();
              setOpen(false);
            }}
          >
            <EyeOff className="h-4 w-4" />
            {t('feed.hide')}
          </button>
          <ReportDialog targetType="post" targetId={post.id} label={displayName} asMenuItem />
          {post.can_delete ? (
            <button
              type="button"
              role="menuitem"
              className={cn(item, 'text-[color:var(--danger)]')}
              onClick={() => {
                setOpen(false);
                if (window.confirm(t('feed.deleteConfirm'))) destroy.mutate();
              }}
            >
              <Trash2 className="h-4 w-4" />
              {t('feed.deletePost')}
            </button>
          ) : null}
        </div>
      ) : null}

      <Modal open={editing} onClose={() => setEditing(false)} title={t('feed.editPost')}>
        <textarea
          className="input min-h-28 w-full"
          value={draft}
          maxLength={5000}
          dir="auto"
          onChange={(event) => setDraft(event.target.value)}
        />
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setEditing(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            loading={update.isPending}
            disabled={!draft.trim() || draft.trim() === post.body}
            onClick={() => update.mutate({ body: draft.trim() })}
          >
            {t('common.save')}
          </Button>
        </div>
      </Modal>

      <Modal open={audience} onClose={() => setAudience(false)} title={t('feed.changeAudience')}>
        <div className="space-y-2">
          {(
            [
              ['public', t('feed.public'), <Globe2 key="g" className="h-4 w-4" />],
              ['followers', t('feed.followers'), <Users key="u" className="h-4 w-4" />],
              ['private', t('feed.private'), <Lock key="l" className="h-4 w-4" />],
            ] as [Visibility, string, JSX.Element][]
          ).map(([value, label, icon]) => (
            <button
              key={value}
              type="button"
              onClick={() => setVisibility(value)}
              className={cn(
                'flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-sm',
                visibility === value ? 'border-[color:var(--primary)] bg-surface-2' : 'hover:bg-surface-2',
              )}
            >
              {icon}
              {label}
            </button>
          ))}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setAudience(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            loading={update.isPending}
            disabled={visibility === post.visibility}
            onClick={() => update.mutate({ visibility })}
          >
            {t('common.save')}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
