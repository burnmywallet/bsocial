import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { Lock, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/core';
import { useI18n } from '@/i18n';

/**
 * The page an invite link opens.
 *
 * It shows only what the API's invite card returns: a name, a description and the
 * privacy setting. No member count, no rules, no posts. Asking to join sends a request
 * that a group admin still has to approve.
 */
export function JoinGroupPage() {
  const { token = '' } = useParams();
  const { t } = useI18n();
  const toast = useToast();
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);

  const card = useQuery({ queryKey: ['invite', token], queryFn: () => api.groups.readInvite(token) });

  const ask = useMutation({
    mutationFn: () => api.groups.joinViaInvite(token, message.trim() || null),
    onSuccess: (result) => {
      if (result.status === 'joined') {
        toast.push(t('invite.joined'), 'success');
        window.location.assign(`/groups/${result.group.slug}`);
        return;
      }
      setSent(true);
      toast.push(t('invite.requested'), 'success');
    },
    onError: (error) => toast.push(errorMessage(error, t, 'invite.error'), 'error'),
  });

  if (card.isLoading) return <Skeleton className="h-48 w-full rounded-2xl" />;
  if (card.isError || !card.data) {
    return <EmptyState icon={<Lock className="h-6 w-6" />} title={t('invite.invalid')} body={t('invite.invalidBody')} />;
  }

  const data = card.data;

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <div className="rounded-2xl border bg-surface p-6 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-2">
          <Users className="h-6 w-6 text-muted" />
        </div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">{t('invite.invitedTo')}</p>
        <h1 className="mt-1 text-xl font-semibold" dir="auto">
          {data.name}
        </h1>
        <p className="mt-1 text-xs text-muted">
          {data.privacy === 'private' ? t('groups.private') : t('groups.public')}
          {data.requires_approval ? ` · ${t('invite.needsApproval')}` : ''}
        </p>
        {data.description ? (
          <p className="mt-3 text-sm text-muted" dir="auto">
            {data.description}
          </p>
        ) : null}

        <div className="mt-5 space-y-2">
          {data.is_member ? (
            <p className="text-sm text-muted">{t('invite.alreadyMember')}</p>
          ) : sent || data.request_pending ? (
            <p className="text-sm text-muted">{t('invite.waiting')}</p>
          ) : (
            <>
              <textarea
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                className="input min-h-20 text-start"
                placeholder={t('invite.messagePlaceholder')}
                maxLength={500}
                dir="auto"
              />
              <Button onClick={() => ask.mutate()} loading={ask.isPending} className="w-full">
                {t('invite.ask')}
              </Button>
            </>
          )}
        </div>
      </div>

      <p className="text-center text-xs text-muted">
        <Link to="/groups" className="underline">
          {t('invite.backToGroups')}
        </Link>
      </p>
    </div>
  );
}
