import { Lock } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { ClickableCard } from '@/components/ui/ClickableCard';
import { useContextMenu, useLongPress } from '@/components/ui/ContextMenu';
import { useUserCommands } from '@/features/menus/entityMenus';
import { Button } from '@/components/ui/Button';
import type { UserCard } from '@/lib/types';
import { useI18n } from '@/i18n';

interface UserRowProps {
  user: UserCard;
  onFollow?: (username: string) => void;
  onUnfollow?: (username: string) => void;
  busy?: boolean;
  isSelf?: boolean;
}

export function UserRow({ user, onFollow, onUnfollow, busy, isSelf }: UserRowProps) {
  const { t } = useI18n();
  const contextMenu = useContextMenu();
  const commands = useUserCommands(user, {
    onFollow: () => onFollow?.(user.username),
    onUnfollow: () => onUnfollow?.(user.username),
  });
  const press = useLongPress(({ x, y }) => contextMenu.open({ groups: commands, x, y, title: user.display_name }));

  return (
    <div {...press}>
    <ClickableCard to={`/u/${user.username}`} label={user.display_name} as="div" className="rounded-xl">
      <div className="flex items-center gap-3 px-2 py-3">
      <span className="shrink-0">
        <Avatar src={user.avatar_url} name={user.display_name} />
      </span>
      <div className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-sm font-semibold">
          <span className="truncate">{user.display_name}</span>
          {user.is_private ? <Lock className="h-3 w-3 text-muted" aria-label={t('discover.private')} /> : null}
        </span>
        <p className="truncate text-xs text-muted"><bdi className="handle">@{user.username}</bdi></p>
      </div>
        {isSelf ? (
          <span className="chip relative z-20">{t('discover.you')}</span>
        ) : user.is_following ? (
          <Button size="sm" variant="secondary" className="relative z-20" onClick={() => onUnfollow?.(user.username)} loading={busy}>
            {t('discover.following')}
          </Button>
        ) : (
          <Button size="sm" className="relative z-20" onClick={() => onFollow?.(user.username)} loading={busy}>
            {t('discover.follow')}
          </Button>
        )}
      </div>
    </ClickableCard>
    </div>
  );
}
