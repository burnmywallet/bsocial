import { useRef, useState } from 'react';
import { Globe2, ImagePlus, Lock, Smile, Users, X } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { useI18n } from '@/i18n';
import { useToast } from '@/components/ui/Toast';
import type { Media, Post, Sticker, Visibility } from '@/lib/types';
import { StickerPicker } from '@/features/stickers/StickerPicker';
import { Avatar } from '@/components/ui/Avatar';
import { StickerImage } from '@/features/stickers/StickerImage';

const MAX_LENGTH = 5000;

const options: { value: Visibility; icon: typeof Globe2; labelKey: string }[] = [
  { value: 'public', icon: Globe2, labelKey: 'feed.public' },
  { value: 'followers', icon: Users, labelKey: 'feed.followers' },
  { value: 'private', icon: Lock, labelKey: 'feed.private' },
];

export function Composer({
  avatarUrl,
  displayName,
  onCreated,
}: {
  avatarUrl: string | null;
  displayName: string;
  onCreated: (post: Post) => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [body, setBody] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('public');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [media, setMedia] = useState<Media[]>([]);
  const [sticker, setSticker] = useState<Sticker | null>(null);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const stickerButton = useRef<HTMLButtonElement>(null);

  async function addFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    const room = 4 - media.length;
    if (room <= 0) {
      setError(t('feed.mediaLimit'));
      return;
    }
    // A post carries a sticker or attachments, never both.
    setSticker(null);
    setUploading(true);
    setError(null);
    try {
      const uploaded: Media[] = [];
      for (const file of Array.from(files).slice(0, room)) {
        uploaded.push(await api.content.uploadAttachment(file));
      }
      setMedia((current) => [...current, ...uploaded]);
    } catch {
      setError(t('feed.mediaError'));
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  function closeStickerPicker() {
    setStickerOpen(false);
    stickerButton.current?.focus();
  }

  function chooseSticker(chosen: Sticker) {
    setSticker(chosen);
    setMedia([]);
    closeStickerPicker();
  }

  async function removeMedia(id: string) {
    setMedia((current) => current.filter((item) => item.id !== id));
    try {
      await api.content.deleteAttachment(id);
    } catch {
      /* the file may already be attached; the composer only drops it from this post */
    }
  }

  const trimmed = body.trim();
  const remaining = MAX_LENGTH - body.length;

  async function submit() {
    if ((!trimmed && !sticker) || busy) return;
    setBusy(true);
    setError(null);
    try {
      const post = await api.content.create({
        body: trimmed,
        visibility,
        media_ids: sticker ? [] : media.map((item) => item.id),
        sticker_id: sticker?.id ?? null,
      });
      setBody('');
      setMedia([]);
      setSticker(null);
      toast.push(t('feed.postCreated'), 'success');
      onCreated(post);
    } catch {
      setError(t('feed.genericError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="card p-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="flex gap-3">
        <Avatar src={avatarUrl} name={displayName} />
        <div className="min-w-0 flex-1">
          <label className="sr-only" htmlFor="composer-body">
            {t('feed.composerPlaceholder')}
          </label>
          <textarea
            id="composer-body"
            className="input min-h-[76px] w-full resize-y"
            placeholder={t('feed.composerPlaceholder')}
            maxLength={MAX_LENGTH}
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
          {media.length > 0 ? (
            <ul className="mt-2 grid grid-cols-2 gap-2">
              {media.map((item) => (
                <li key={item.id} className="relative overflow-hidden rounded-xl border">
                  {item.kind === 'attachment' && item.url.includes('?') === false && item.width === null ? (
                    <video src={item.url} controls className="max-h-48 w-full bg-black object-contain" />
                  ) : (
                    <img src={item.url} alt="" className="max-h-48 w-full object-cover" />
                  )}
                  <button
                    type="button"
                    className="absolute end-1 top-1 rounded-full bg-black/70 p-1 text-white"
                    aria-label={t('feed.removeMedia')}
                    onClick={() => void removeMedia(item.id)}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {sticker ? (
            <div className="mt-2 inline-flex items-center gap-2 rounded-xl border bg-surface-2 p-2">
              <StickerImage sticker={sticker} />
              <button
                type="button"
                className="rounded-full p-1 text-muted hover:bg-surface"
                aria-label={t('feed.removeSticker')}
                onClick={() => setSticker(null)}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ) : null}
          {error ? <p className="mt-2 text-xs text-[color:var(--danger)]">{error}</p> : null}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInput}
                type="file"
                className="hidden"
                accept="image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm"
                multiple
                onChange={(event) => void addFiles(event.target.files)}
              />
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="gap-1.5 whitespace-nowrap"
                loading={uploading}
                onClick={() => fileInput.current?.click()}
              >
                <ImagePlus className="h-4 w-4" />
                {uploading ? t('feed.uploading') : t('feed.addMedia')}
              </Button>
              <div className="relative">
                <Button
                  ref={stickerButton}
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="gap-1.5 whitespace-nowrap"
                  onClick={() => (stickerOpen ? closeStickerPicker() : setStickerOpen(true))}
                  aria-expanded={stickerOpen}
                  aria-label={t('feed.stickers')}
                >
                  <Smile className="h-4 w-4" />
                  {t('feed.sticker')}
                </Button>
                {stickerOpen ? (
                  <StickerPicker
                    onSelect={chooseSticker}
                    onClose={closeStickerPicker}
                    ignoreRef={stickerButton}
                  />
                ) : null}
              </div>
              <label className="sr-only" htmlFor="composer-visibility">
                {t('feed.visibility')}
              </label>
              <select
                id="composer-visibility"
                className="input py-1.5 text-xs"
                value={visibility}
                onChange={(event) => setVisibility(event.target.value as Visibility)}
              >
                {options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {t(option.labelKey)}
                  </option>
                ))}
              </select>
              <span
                className={
                  remaining < 200
                    ? 'whitespace-nowrap text-[11px] text-[color:var(--danger)]'
                    : 'hidden whitespace-nowrap text-[11px] text-muted sm:inline'
                }
              >
                {t('feed.charsLeft', { count: remaining })}
              </span>
            </div>
            <Button type="submit" size="sm" loading={busy} disabled={!trimmed && !sticker}>
              {busy ? t('feed.posting') : t('feed.post')}
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
}
