import type { Media } from '@/lib/types';
import { asRecord, optionalNumber, optionalString, requiredString } from '@/core/validate';

export type { Media };

/** A video is played, a picture is shown: the mime type is the only thing that says which. */
export function isVideo(media: Pick<Media, 'mime_type'>): boolean {
  return (media.mime_type ?? '').startsWith('video/');
}

/** The box a picture should occupy before it loads, so the page does not jump. */
export function aspectRatio(media: Pick<Media, 'width' | 'height'>): string | undefined {
  return media.width && media.height ? `${media.width} / ${media.height}` : undefined;
}

export function parseMedia(raw: unknown): Media {
  const source = asRecord(raw, 'media');
  return {
    id: requiredString(source, 'id'),
    kind: optionalString(source, 'kind') ?? 'image',
    mime_type: optionalString(source, 'mime_type'),
    width: optionalNumber(source, 'width'),
    height: optionalNumber(source, 'height'),
    url: requiredString(source, 'url'),
    thumbnail_url: optionalString(source, 'thumbnail_url'),
  };
}
