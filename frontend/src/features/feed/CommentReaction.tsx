import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useI18n } from '@/i18n';
import { useToast } from '@/components/ui/Toast';
import type { Comment, ReactionKind } from '@/lib/types';
import { ReactionControl, type ReactionCounts } from './ReactionControl';

/**
 * Reactions on one comment, the same control posts use: one button that sets a kind,
 * takes it back when the same kind is picked again, and shows the per-kind chips and
 * the total instead of a bare number.
 *
 * The comment listing already carries the tallies and the viewer's own pick, so the
 * control starts from the payload and then keeps its own copy, the way a post card does.
 */
export function CommentReaction({ comment, onReacted }: { comment: Comment; onReacted?: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [reaction, setReaction] = useState<ReactionKind | null>(comment.my_reaction);
  const [counts, setCounts] = useState<ReactionCounts>(comment.reaction_counts ?? {});

  const react = useMutation({
    mutationFn: (kind: ReactionKind) =>
      reaction === kind
        ? api.content.unreactToComment(comment.id)
        : api.content.reactToComment(comment.id, kind),
    onSuccess: (summary) => {
      setReaction(summary.my_reaction);
      setCounts(summary.reaction_counts ?? {});
      // The same invalidation a reel reaction does: the server's tallies replace the
      // cached list, while the payload copy above keeps the row instant.
      onReacted?.();
    },
    onError: () => toast.push(t('feed.genericError'), 'error'),
  });

  return <ReactionControl compact reaction={reaction} counts={counts} onPick={(kind) => react.mutateAsync(kind)} />;
}
