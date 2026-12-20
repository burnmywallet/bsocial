import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useI18n } from '@/i18n';
import { useToast } from '@/components/ui/Toast';

/**
 * The story form, in a dialog on the feed and inline on a page's own surface.
 *
 * `pageId` publishes as that page: the page's team only, and public like the page.
 */
export function StoryComposer({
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
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const create = useMutation({
    mutationFn: async () => {
      let mediaId: string | null = null;
      if (file) {
        const media = await api.content.uploadAttachment(file);
        mediaId = media.id;
      }
      const payload = { body: text.trim() || undefined, media_id: mediaId };
      return pageId ? api.pages.createStory(pageId, payload) : api.stories.create(payload);
    },
    onSuccess: () => {
      setText('');
      setFile(null);
      toast.push(t('stories.created'), 'success');
      onCreated();
    },
    onError: (err) => toast.push(err instanceof ApiError ? err.message : t('stories.error'), 'error'),
  });

  const fields = (
    <div className="space-y-3">
      <textarea
        className="input min-h-[90px] w-full"
        placeholder={t('stories.textPlaceholder')}
        maxLength={500}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <input
        ref={fileInput}
        type="file"
        aria-hidden="true"
        className="hidden"
        accept="image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm"
        onChange={(event) => setFile(event.target.files?.[0] ?? null)}
      />
      {pageId ? (
        <p className="text-xs text-muted">
          {pageAudience === 'followers' ? t('pages.followersNote') : t('pages.publicNote')}
        </p>
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <Button size="sm" variant="ghost" onClick={() => fileInput.current?.click()}>
          {file ? file.name.slice(0, 24) : t('stories.pickMedia')}
        </Button>
        <div className="flex gap-2">
          {file ? (
            <Button size="sm" variant="ghost" onClick={() => setFile(null)} aria-label={t('common.remove')}>
              <X className="h-3.5 w-3.5" />
            </Button>
          ) : null}
          <Button
            size="sm"
            loading={create.isPending}
            disabled={!text.trim() && !file}
            onClick={() => create.mutate()}
          >
            {create.isPending ? t('stories.publishing') : t('stories.publish')}
          </Button>
        </div>
      </div>
    </div>
  );

  if (inline) return fields;
  return (
    <Modal open={open} onClose={onClose ?? (() => undefined)} title={t('stories.createTitle')}>
      {fields}
    </Modal>
  );
}
