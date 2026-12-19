import type { Sticker } from '@/lib/types';

/**
 * A sticker renders at a fixed size and is never cropped, which is what separates it from a
 * photo attachment in a post. The url comes from the catalogue, so changing the artwork set
 * is a manifest and assets change, not a component change.
 */
export function StickerImage({ sticker }: { sticker: Sticker }) {
  return (
    <img
      src={sticker.url}
      alt={sticker.name}
      width={96}
      height={96}
      loading="lazy"
      className="h-24 w-24 object-contain"
    />
  );
}
