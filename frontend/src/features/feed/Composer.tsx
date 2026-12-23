import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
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
  pageId,
  pageAudience = 'public',
  variant = 'card',
  placeholder,
}: {
  avatarUrl: string | null;
  displayName: string;
  onCreated: (post: Post | null) => void;
  /** Publish as this page instead of as the signed-in person. */
  pageId?: string;
  /** Who the page shares with, so the audience shown is the one the server will use. */
  pageAudience?: 'public' | 'followers';
  /** `plain` drops the card wrapper so a page can own the surface around it. */
  variant?: 'card' | 'plain';
  /** Overrides the writing prompt, so a page asks in its own words. */
  placeholder?: string;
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
  // The owner sets how many attachments a post may carry; the composer stops at the same
  // number the API enforces instead of keeping its own copy of it.
  const config = useQuery({ queryKey: ['public-config'], queryFn: () => api.config(), staleTime: 5 * 60 * 1000 });
  const mediaLimit = config.data?.post_media_limit ?? 4;
  const stickerButton = useRef<HTMLButtonElement>(null);

  async function addFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    const room = mediaLimit - media.length;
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
      const mediaIds = sticker ? [] : media.map((item) => item.id);
      // A page post carries no audience choice of its own: the page's audience setting
      // decides, so this composer does not offer one.
      const post = pageId
        ? ((
            await api.pages.createPost(pageId, {
              body: trimmed,
              media_ids: mediaIds,
              sticker_id: sticker?.id ?? null,
            })
          ).items[0] ?? null)
        : await api.content.create({
            body: trimmed,
            visibility,
            media_ids: mediaIds,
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
      className={variant === 'card' ? 'card p-4' : ''}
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
            className="composer-input min-h-[84px] w-full"
            placeholder={placeholder ?? t('feed.composerPlaceholder')}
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
        </div>
      </div>
      {/* Sibling of the avatar row so the hairline spans the whole card instead of
          stopping at the avatar column, which read as a misaligned line in RTL. */}
      <div className="mt-3 -mx-4 flex flex-nowrap items-center justify-between gap-2 border-t px-4 pt-3">
        <div className="flex min-w-0 flex-nowrap items-center gap-1.5">
          <input
            ref={fileInput}
            type="file"
            aria-hidden="true"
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
            aria-label={t('feed.addMedia')}
            onClick={() => fileInput.current?.click()}
          >
            <ImagePlus className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">{uploading ? t('feed.uploading') : t('feed.addMedia')}</span>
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
              <Smile className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">{t('feed.sticker')}</span>
            </Button>
            {stickerOpen ? (
              <StickerPicker
                onSelect={chooseSticker}
                onClose={closeStickerPicker}
                ignoreRef={stickerButton}
              />
            ) : null}
          </div>
          {pageId ? (
            <span
              className="composer-chip gap-1 whitespace-nowrap"
              title={pageAudience === 'followers' ? t('pages.followersNote') : t('pages.publicNote')}
            >
              {pageAudience === 'followers' ? (
                <Users className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Globe2 className="h-3.5 w-3.5 shrink-0" />
              )}
              {pageAudience === 'followers' ? t('feed.followers') : t('feed.public')}
            </span>
          ) : (
            <>
              <label className="sr-only" htmlFor="composer-visibility">
                {t('feed.visibility')}
              </label>
              <select
                id="composer-visibility"
                className="composer-chip min-w-0 max-w-[8.5rem] shrink"
                value={visibility}
                onChange={(event) => setVisibility(event.target.value as Visibility)}
              >
                {options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {t(option.labelKey)}
                  </option>
                ))}
              </select>
            </>
          )}
          {/* Quiet by default: the count only appears when it is nearly a problem. */}
          {remaining < 200 ? (
            <span className="hidden whitespace-nowrap text-caption text-[color:var(--danger)] sm:inline">
              {t('feed.charsLeft', { count: remaining })}
            </span>
          ) : null}
        </div>
        <Button type="submit" className="min-w-[92px] shrink-0" loading={busy} disabled={!trimmed && !sticker}>
          {busy ? t('feed.posting') : t('feed.post')}
        </Button>
      </div>
    </form>
  );
}
