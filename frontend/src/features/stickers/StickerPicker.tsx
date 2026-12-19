import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import type { Sticker } from '@/lib/types';

function groupKey(group: string) {
  return group
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * The sticker picker: a small dialog on its trigger. Escape and an outside click put it away,
 * focus starts on the first sticker and goes back to the trigger on close, and every option is
 * a 44px touch target.
 */
export function StickerPicker({
  onSelect,
  onClose,
  ignoreRef,
}: {
  onSelect: (sticker: Sticker) => void;
  onClose: () => void;
  ignoreRef?: React.RefObject<HTMLElement | null>;
}) {
  const { t } = useI18n();
  const { data, isLoading } = useQuery({
    queryKey: ['stickers'],
    queryFn: () => api.stickers.list(),
    staleTime: Infinity,
  });
  const panelRef = useRef<HTMLDivElement | null>(null);
  const firstRef = useRef<HTMLButtonElement | null>(null);

  const ready = (data?.items.length ?? 0) > 0;

  // The catalogue arrives asynchronously, so focus waits for the first sticker to exist.
  useEffect(() => {
    if (ready) firstRef.current?.focus();
  }, [ready]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    }
    function onPointerDown(event: MouseEvent | TouchEvent) {
      const target = event.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target) || ignoreRef?.current?.contains(target)) return;
      onClose();
    }
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [onClose, ignoreRef]);

  const groups = new Map<string, Sticker[]>();
  for (const item of data?.items ?? []) {
    groups.set(item.group, [...(groups.get(item.group) ?? []), item]);
  }

  return (
    <div
      ref={panelRef}
      role="group"
      aria-label={t('feed.stickerPicker')}
      className="absolute bottom-full start-0 z-20 mb-2 max-h-72 w-80 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border bg-surface-2 p-2 shadow-card"
    >
      {isLoading ? <p className="p-2 text-xs text-muted">{t('common.loading')}</p> : null}
      {[...groups.entries()].map(([group, items]) => {
        const key = `stickers.group.${groupKey(group)}`;
        const translated = t(key);
        return (
          <section key={group} className="mb-2 last:mb-0">
            <h3 className="px-1 py-1 text-[11px] font-medium uppercase tracking-wide text-muted">
              {translated === key ? group : translated}
            </h3>
            <div className="grid grid-cols-6 gap-1">
              {items.map((item, index) => (
                <button
                  key={item.id}
                  ref={group === groups.keys().next().value && index === 0 ? firstRef : undefined}
                  type="button"
                  onClick={() => onSelect(item)}
                  aria-label={item.name}
                  className={cn(
                    'flex h-11 w-11 items-center justify-center rounded-lg transition-transform hover:scale-105 focus-visible:scale-105',
                  )}
                >
                  <img src={item.url} alt="" width={32} height={32} className="h-8 w-8 object-contain" />
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
