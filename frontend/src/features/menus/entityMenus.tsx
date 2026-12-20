import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  BellOff,
  Bookmark,
  BookmarkMinus,
  Copy,
  Download,
  ExternalLink,
  EyeOff,
  Flag,
  Link2,
  LogOut,
  MessageSquarePlus,
  Trash2,
  UserMinus,
  UserPlus,
  UserX,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useI18n } from '@/i18n';
import { useToast } from '@/components/ui/Toast';
import { useReport } from '@/features/moderation/ReportProvider';
import type { MenuGroup } from '@/components/ui/ContextMenu';
import type { Comment, Group, Post, Reel, SocialPage, UserCard } from '@/lib/types';

/** Copying has to work on a phone and on a plain-http page, where the async API is absent. */
function copyText(value: string): boolean {
  try {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    /* fall through to the prompt below */
  }
  window.prompt('', value);
  return false;
}

/**
 * The commands for each kind of thing, in one place.
 *
 * A card, a row and a screen all hand the same object to the same builder, so the
 * post in the feed and the post on its own page offer the same list. Commands that
 * this build has no API for are simply not offered.
 */
export function usePostCommands(post: Post, options: { onSavedChange?: (saved: boolean) => void; onRemoved?: (id: string) => void } = {}) {
  const { t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const report = useReport();

  const run = useCallback(
    async (action: () => Promise<unknown>, message: string) => {
      try {
        await action();
        toast.push(message, 'success');
        void queryClient.invalidateQueries({ queryKey: ['feed'] });
      } catch {
        toast.push(t('feed.genericError'), 'error');
      }
    },
    [queryClient, t, toast],
  );

  const groups: MenuGroup[] = [
    {
      commands: [
        {
          id: 'open',
          label: t('menu.openPost'),
          icon: <ExternalLink className="h-4 w-4" />,
          shortcut: '↵',
          onSelect: () => navigate(`/p/${post.id}`),
        },
        {
          id: 'save',
          label: post.saved ? t('feed.unsave') : t('feed.save'),
          icon: post.saved ? <BookmarkMinus className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />,
          shortcut: 'S',
          onSelect: () =>
            run(async () => {
              if (post.saved) await api.content.unsave(post.id);
              else await api.content.save(post.id);
              options.onSavedChange?.(!post.saved);
            }, post.saved ? t('feed.unsaved') : t('feed.savedToast')),
        },
        {
          id: 'hide',
          label: t('feed.hide'),
          icon: <EyeOff className="h-4 w-4" />,
          shortcut: 'H',
          onSelect: () =>
            run(async () => {
              await api.content.hide(post.id);
              options.onRemoved?.(post.id);
            }, t('feed.hidden')),
        },
      ],
    },
    {
      label: t('menu.shareGroup'),
      commands: [
        {
          id: 'copy-link',
          label: t('feed.copyLink'),
          icon: <Link2 className="h-4 w-4" />,
          shortcut: 'L',
          onSelect: () => {
            copyText(`${window.location.origin}/p/${post.id}`);
            toast.push(t('feed.linkCopied'), 'success');
          },
        },
        {
          id: 'copy-text',
          label: t('menu.copyText'),
          icon: <Copy className="h-4 w-4" />,
          onSelect: () => {
            copyText(post.body);
            toast.push(t('menu.copied'), 'success');
          },
        },
        ...(post.media.length > 0
          ? [
              {
                id: 'download',
                label: t('menu.downloadMedia'),
                icon: <Download className="h-4 w-4" />,
                onSelect: () => window.open(post.media[0].url, '_blank', 'noopener'),
              },
            ]
          : []),
      ],
    },
    {
      label: t('menu.actionsGroup'),
      commands: [
        {
          id: 'report',
          label: t('reports.report'),
          icon: <Flag className="h-4 w-4" />,
          onSelect: () => report({ targetType: 'post', targetId: post.id, label: post.author.display_name }),
        },
        ...(post.can_delete
          ? [
              {
                id: 'delete',
                label: t('common.delete'),
                icon: <Trash2 className="h-4 w-4" />,
                tone: 'danger' as const,
                onSelect: () =>
                  run(async () => {
                    await api.content.remove(post.id);
                    options.onRemoved?.(post.id);
                  }, t('feed.postDeleted')),
              },
            ]
          : []),
      ],
    },
  ];

  return groups;
}

export function useUserCommands(user: UserCard, options: { onFollow?: () => void; onUnfollow?: () => void; onBlocked?: () => void } = {}) {
  const { t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const report = useReport();

  const run = useCallback(
    async (action: () => Promise<unknown>, message: string) => {
      try {
        await action();
        toast.push(message, 'success');
        void queryClient.invalidateQueries({ queryKey: ['users'] });
      } catch {
        toast.push(t('common.error'), 'error');
      }
    },
    [queryClient, t, toast],
  );

  return [
    {
      commands: [
        {
          id: 'open',
          label: t('menu.openProfile'),
          icon: <ExternalLink className="h-4 w-4" />,
          onSelect: () => navigate(`/u/${user.username}`),
        },
        {
          id: 'follow',
          label: user.is_following ? t('discover.unfollow') : t('discover.follow'),
          icon: user.is_following ? <UserMinus className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />,
          shortcut: 'F',
          onSelect: () =>
            run(async () => {
              if (user.is_following) {
                await api.users.unfollow(user.username);
                options.onUnfollow?.();
              } else {
                await api.users.follow(user.username);
                options.onFollow?.();
              }
            }, user.is_following ? t('discover.unfollowed') : t('discover.followed')),
        },
      ],
    },
    {
      label: t('menu.shareGroup'),
      commands: [
        {
          id: 'copy-username',
          label: t('menu.copyUsername'),
          icon: <Copy className="h-4 w-4" />,
          onSelect: () => {
            copyText(`@${user.username}`);
            toast.push(t('menu.copied'), 'success');
          },
        },
        {
          id: 'copy-profile',
          label: t('menu.copyProfileLink'),
          icon: <Link2 className="h-4 w-4" />,
          onSelect: () => {
            copyText(`${window.location.origin}/u/${user.username}`);
            toast.push(t('feed.linkCopied'), 'success');
          },
        },
      ],
    },
    {
      label: t('menu.actionsGroup'),
      commands: [
        {
          id: 'block',
          label: t('menu.block'),
          icon: <UserX className="h-4 w-4" />,
          onSelect: () =>
            run(async () => {
              await api.users.block(user.username);
              options.onBlocked?.();
            }, t('menu.blocked')),
        },
        {
          id: 'report',
          label: t('reports.report'),
          icon: <Flag className="h-4 w-4" />,
          onSelect: () => report({ targetType: 'user', targetId: user.id, label: user.display_name }),
        },
      ],
    },
  ] as MenuGroup[];
}

export function useGroupCommands(group: Group, options: { onJoin?: () => void; onLeft?: () => void } = {}) {
  const { t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const report = useReport();

  const run = useCallback(
    async (action: () => Promise<unknown>, message: string) => {
      try {
        await action();
        toast.push(message, 'success');
        void queryClient.invalidateQueries({ queryKey: ['groups'] });
      } catch {
        toast.push(t('common.error'), 'error');
      }
    },
    [queryClient, t, toast],
  );

  return [
    {
      commands: [
        {
          id: 'open',
          label: t('groups.open'),
          icon: <ExternalLink className="h-4 w-4" />,
          onSelect: () => navigate(`/groups/${group.slug}`),
        },
        {
          id: 'share',
          label: t('menu.copyLink'),
          icon: <Link2 className="h-4 w-4" />,
          onSelect: () => {
            copyText(`${window.location.origin}/groups/${group.slug}`);
            toast.push(t('feed.linkCopied'), 'success');
          },
        },
      ],
    },
    {
      label: t('menu.actionsGroup'),
      commands: [
        group.is_member
          ? {
              id: 'leave',
              label: t('groups.leave'),
              icon: <LogOut className="h-4 w-4" />,
              tone: 'danger' as const,
              onSelect: () =>
                run(async () => {
                  await api.groups.leave(group.id);
                  options.onLeft?.();
                }, t('groups.left')),
            }
          : {
              id: 'join',
              label: group.privacy === 'private' ? t('groups.requestToJoin') : t('groups.join'),
              icon: <UserPlus className="h-4 w-4" />,
              onSelect: () => options.onJoin?.(),
            },
        {
          id: 'report',
          label: t('reports.report'),
          icon: <Flag className="h-4 w-4" />,
          onSelect: () => report({ targetType: 'group', targetId: group.id, label: group.name }),
        },
      ],
    },
  ] as MenuGroup[];
}

export function usePageCommands(page: SocialPage, options: { onUnfollow?: () => void } = {}) {
  const { t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const report = useReport();

  return [
    {
      commands: [
        {
          id: 'open',
          label: t('pages.open'),
          icon: <ExternalLink className="h-4 w-4" />,
          onSelect: () => navigate(`/pages/${page.slug}`),
        },
        {
          id: 'share',
          label: t('menu.copyLink'),
          icon: <Link2 className="h-4 w-4" />,
          onSelect: () => {
            copyText(`${window.location.origin}/pages/${page.slug}`);
            toast.push(t('feed.linkCopied'), 'success');
          },
        },
      ],
    },
    {
      label: t('menu.actionsGroup'),
      commands: [
        ...(page.is_following
          ? [
              {
                id: 'unfollow',
                label: t('pages.unfollow'),
                icon: <BellOff className="h-4 w-4" />,
                onSelect: async () => {
                  try {
                    await api.pages.unfollow(page.id);
                    options.onUnfollow?.();
                    void queryClient.invalidateQueries({ queryKey: ['pages'] });
                    toast.push(t('pages.unfollowed'), 'success');
                  } catch {
                    toast.push(t('common.error'), 'error');
                  }
                },
              },
            ]
          : []),
        {
          id: 'report',
          label: t('reports.report'),
          icon: <Flag className="h-4 w-4" />,
          onSelect: () => report({ targetType: 'page', targetId: page.id, label: page.name }),
        },
      ],
    },
  ] as MenuGroup[];
}

export function useReelCommands(reel: Reel, options: { muted: boolean; onToggleMuted: () => void; onRemoved?: (id: string) => void } = { muted: true, onToggleMuted: () => {} }) {
  const { t } = useI18n();
  const toast = useToast();
  const report = useReport();
  const queryClient = useQueryClient();

  return [
    {
      commands: [
        {
          id: 'mute',
          label: options.muted ? t('menu.unmute') : t('menu.mute'),
          icon: options.muted ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />,
          shortcut: 'M',
          onSelect: options.onToggleMuted,
        },
        {
          id: 'share',
          label: t('menu.copyLink'),
          icon: <Link2 className="h-4 w-4" />,
          onSelect: () => {
            copyText(`${window.location.origin}/reels#${reel.id}`);
            toast.push(t('feed.linkCopied'), 'success');
          },
        },
        {
          id: 'download',
          label: t('menu.downloadMedia'),
          icon: <Download className="h-4 w-4" />,
          onSelect: () => window.open(reel.media?.url ?? '', '_blank', 'noopener'),
        },
      ],
    },
    {
      label: t('menu.actionsGroup'),
      commands: [
        {
          id: 'report',
          label: t('reports.report'),
          icon: <Flag className="h-4 w-4" />,
          onSelect: () => report({ targetType: 'reel', targetId: reel.id, label: reel.author.display_name }),
        },
        ...(reel.can_delete
          ? [
              {
                id: 'delete',
                label: t('common.delete'),
                icon: <Trash2 className="h-4 w-4" />,
                tone: 'danger' as const,
                onSelect: async () => {
                  try {
                    await api.reels.remove(reel.id);
                    options.onRemoved?.(reel.id);
                    void queryClient.invalidateQueries({ queryKey: ['reels'] });
                    toast.push(t('reels.deleted'), 'success');
                  } catch {
                    toast.push(t('common.error'), 'error');
                  }
                },
              },
            ]
          : []),
        {
          id: 'not-interested',
          label: t('menu.notInterested'),
          icon: <MessageSquarePlus className="h-4 w-4" />,
          onSelect: () => toast.push(t('menu.noted'), 'info'),
        },
      ],
    },
  ] as MenuGroup[];
}

export function useCommentCommands(comment: Comment, options: { onRemoved?: (id: string) => void } = {}) {
  const { t } = useI18n();
  const toast = useToast();
  const report = useReport();
  const queryClient = useQueryClient();

  return [
    {
      commands: [
        {
          id: 'copy',
          label: t('menu.copyText'),
          icon: <Copy className="h-4 w-4" />,
          onSelect: () => {
            copyText(comment.body);
            toast.push(t('menu.copied'), 'success');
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
          icon: <Flag className="h-4 w-4" />,
          onSelect: () => report({ targetType: 'comment', targetId: comment.id, label: comment.author.display_name }),
        },
        ...(comment.can_delete
          ? [
              {
                id: 'delete',
                label: t('common.delete'),
                icon: <Trash2 className="h-4 w-4" />,
                tone: 'danger' as const,
                onSelect: async () => {
                  try {
                    await api.content.removeComment(comment.id);
                    options.onRemoved?.(comment.id);
                    void queryClient.invalidateQueries({ queryKey: ['comments'] });
                    toast.push(t('feed.commentDeleted'), 'success');
                  } catch {
                    toast.push(t('common.error'), 'error');
                  }
                },
              },
            ]
          : []),
      ],
    },
  ] as MenuGroup[];
}
