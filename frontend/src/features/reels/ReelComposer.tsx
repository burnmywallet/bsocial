import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { errorMessage } from '@/core';
import { useI18n } from '@/i18n';
import { useToast } from '@/components/ui/Toast';
import type { Visibility } from '@/lib/types';

/**
 * The reel form, in a dialog on the reels page and inline on a page's own surface.
 *
 * `pageId` publishes as that page: the page's team only, and public like the page, so
 * the audience selector is not offered there.
 */
export function ReelComposer({
  open = false,
  onClose,
  onCreated,
  pageId,
  pageAudience = 'public',
  inline = false,
}: {
  open?: boolean;
  onClose?: () => void;
  onCreated: () => void;
  pageId?: string;
  pageAudience?: 'public' | 'followers';
  inline?: boolean;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [caption, setCaption] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('public');

  const publish = useMutation({
    mutationFn: async () => {
      if (!file) throw new ApiError(0, 'no_file', t('reels.pickVideo'));
      const media = await api.content.uploadAttachment(file);
      const payload = { media_id: media.id, caption: caption.trim() || null };
      return pageId ? api.pages.createReel(pageId, payload) : api.reels.create({ ...payload, visibility });
    },
    onSuccess: () => {
      setFile(null);
      setCaption('');
      toast.push(t('reels.published'), 'success');
      onCreated();
    },
    onError: (error) => {
      toast.push(errorMessage(error, t, 'reels.genericError'), 'error');
    },
  });

  const fields = (
    <div className="space-y-4">
      <label className="block">
        <span className="label">{t('reels.videoFile')}</span>
        <input
          type="file"
          aria-hidden="true"
          accept="video/mp4,video/webm"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          className="block w-full text-sm"
        />
        <span className="mt-1 block text-xs text-muted">{t('reels.videoHint')}</span>
      </label>
      <label className="block">
        <span className="label">{t('reels.caption')}</span>
        <textarea
          value={caption}
          onChange={(event) => setCaption(event.target.value)}
          className="input min-h-24"
          maxLength={2200}
          placeholder={t('reels.captionPlaceholder')}
          dir="auto"
        />
      </label>
      {pageId ? (
        <p className="text-xs text-muted">
          {pageAudience === 'followers' ? t('pages.followersNote') : t('pages.publicNote')}
        </p>
      ) : (
        <label className="block">
          <span className="label">{t('reels.visibility')}</span>
          <select
            value={visibility}
            onChange={(event) => setVisibility(event.target.value as Visibility)}
            className="input"
          >
            <option value="public">{t('visibility.public')}</option>
            <option value="followers">{t('visibility.followers')}</option>
            <option value="private">{t('visibility.private')}</option>
          </select>
        </label>
      )}
      <div className="flex justify-end gap-2">
        {inline ? null : (
          <Button variant="secondary" onClick={onClose} type="button">
            {t('common.cancel')}
          </Button>
        )}
        <Button onClick={() => publish.mutate()} disabled={!file} loading={publish.isPending} type="button">
          {t('reels.publish')}
        </Button>
      </div>
    </div>
  );

  if (inline) return fields;
  return (
    <Modal open={open} onClose={onClose ?? (() => undefined)} title={t('reels.newReel')}>
      {fields}
    </Modal>
  );
}
