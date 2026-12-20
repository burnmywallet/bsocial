import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Heart } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import type { ReactionKind } from '@/lib/types';
import { REACTION_GLYPHS, REACTION_KINDS } from './reactions';

export type ReactionCounts = Partial<Record<ReactionKind, number>>;

export function reactionTotal(counts: ReactionCounts): number {
  return REACTION_KINDS.reduce((total, kind) => total + (counts[kind] ?? 0), 0);
}

/** Space kept between the panel and whatever edge it is up against. */
const GUTTER = 8;
/** Space between the trigger and the panel. */
const PICKER_GAP = 4;

/**
 * The kinds people actually picked, as small chips.
 *
 * `labelled` is for the row that stands on its own (the post's tally line): it becomes a
 * group named "Reactions" whose chips each say the kind and its count, so a screen
 * reader gets "Love 3, Haha 1" instead of a run of emoji. Inside the trigger the chips
 * stay decorative, because the button's own label carries the tally.
 */
export function ReactionGlyphs({
  counts,
  limit = 3,
  labelled = false,
}: {
  counts: ReactionCounts;
  limit?: number;
  labelled?: boolean;
}) {
  const { t } = useI18n();
  const used = REACTION_KINDS.filter((kind) => (counts[kind] ?? 0) > 0);
  if (used.length === 0) return null;
  const chips = (
    <span className="flex -space-x-1 rtl:space-x-reverse" aria-hidden>
      {used.slice(0, limit).map((kind) => (
        <span key={kind} className="rounded-full bg-surface-2 px-1 text-[11px] leading-5">
          {REACTION_GLYPHS[kind]}
        </span>
      ))}
    </span>
  );
  if (!labelled) return chips;
  return (
    <span role="group" aria-label={t('feed.reaction.summary')} className="inline-flex items-center">
      {chips}
      {/* Every kind is named, not only the three chips that fit, so the count adds up. */}
      <span className="sr-only">
        {used.map((kind) => `${t(`feed.reaction.${kind}`)} ${counts[kind] ?? 0}`).join(', ')}
      </span>
    </span>
  );
}

type Placement = { top: number; left: number; maxWidth: number | null; maxHeight: number | null };

/**
 * The reaction trigger and its picker.
 *
 * Posts and comments share this so both behave the same: one control that sets a kind
 * and takes it back when the same kind is picked again, Escape and a click elsewhere
 * close the picker, focus moves to the first kind on open and back to the trigger on
 * close, and every option is a 44x44 target.
 *
 * The panel is portalled to the document and positioned in viewport coordinates. It has
 * to be: every ancestor that scrolls or hides its overflow clips it, and a comment thread
 * inside a reel card is three of those deep, so a panel nested in the trigger was cut off
 * no matter how carefully it was placed inside that box.
 *
 * `onPick` may return a promise; the picker stays open until it settles and then closes,
 * so a slow request never leaves the menu looking like it did nothing.
 */
export function ReactionControl({
  reaction,
  counts,
  onPick,
  compact = false,
}: {
  reaction: ReactionKind | null;
  counts: ReactionCounts;
  onPick: (kind: ReactionKind) => void | Promise<unknown>;
  compact?: boolean;
}) {
  const { t } = useI18n();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const firstOptionRef = useRef<HTMLButtonElement | null>(null);
  // The panel is invisible until it has been placed, and a hidden element cannot take
  // focus, so the first option is focused once placement has been applied.
  const focusFirstOnOpen = useRef(false);
  const total = reactionTotal(counts);
  // The trigger's visible content is emoji and a bare number, and an aria-label replaces
  // it, so the label has to carry the count itself or the tally is lost to a screen reader.
  const tally = total === 1 ? t('feed.reactionsOne') : t('feed.reactionsCount', { count: total });
  const triggerLabel = `${reaction ? t(`feed.reaction.${reaction}`) : t('feed.react')}${
    total > 0 ? `, ${tally}` : ''
  }`;

  const closePicker = () => {
    setPickerOpen(false);
    setPlacement(null);
    triggerRef.current?.focus();
  };

  const openPicker = () => {
    // Every opening measures the panel's natural size: a size carried over from the last
    // open would make this open's fit decision from a stale measurement.
    setPlacement(null);
    focusFirstOnOpen.current = true;
    setPickerOpen(true);
  };

  // Measured, never guessed: the panel's rendered width decides which side of the trigger
  // it hangs from, and its rendered height (which changes once the options wrap) decides
  // whether it sits above or below. Whichever way it goes it stays inside the viewport,
  // and narrows or shortens rather than running off the edge.
  const place = useCallback(() => {
    const trigger = triggerRef.current;
    const picker = pickerRef.current;
    if (!trigger || !picker) return;
    const rect = trigger.getBoundingClientRect();
    // Measure without the constraints this function applied last time, or a panel that was
    // narrowed or shortened would report that size as its natural one and never grow back.
    const appliedMaxWidth = picker.style.maxWidth;
    const appliedMaxHeight = picker.style.maxHeight;
    picker.style.maxWidth = '';
    picker.style.maxHeight = '';
    const naturalWidth = picker.offsetWidth;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const widest = viewportWidth - GUTTER * 2;
    const width = Math.min(naturalWidth, widest);
    // Height has to be measured at the width the panel will actually render at: a panel
    // narrowed here wraps its options onto more rows and comes out taller than it was.
    if (naturalWidth > widest) picker.style.maxWidth = `${widest}px`;
    const naturalHeight = picker.offsetHeight;
    picker.style.maxWidth = appliedMaxWidth;
    picker.style.maxHeight = appliedMaxHeight;
    let left: number;
    if (rect.left + width + GUTTER <= viewportWidth) {
      left = rect.left;
    } else if (rect.right - width - GUTTER >= 0) {
      left = rect.right - width;
    } else {
      const centered = (rect.left + rect.right) / 2 - width / 2;
      left = Math.min(Math.max(GUTTER, centered), viewportWidth - width - GUTTER);
    }

    let top: number;
    let maxHeight: number | null = null;
    if (rect.top - naturalHeight - PICKER_GAP >= GUTTER) {
      top = rect.top - naturalHeight - PICKER_GAP;
    } else if (rect.bottom + naturalHeight + PICKER_GAP <= viewportHeight - GUTTER) {
      top = rect.bottom + PICKER_GAP;
    } else {
      const roomAbove = rect.top - PICKER_GAP - GUTTER;
      const roomBelow = viewportHeight - rect.bottom - PICKER_GAP - GUTTER;
      if (roomAbove >= roomBelow) {
        maxHeight = Math.max(88, roomAbove);
        top = rect.top - PICKER_GAP - maxHeight;
      } else {
        maxHeight = Math.max(88, roomBelow);
        top = rect.bottom + PICKER_GAP;
      }
    }

    setPlacement((current) =>
      current &&
      Math.abs(current.top - top) < 0.5 &&
      Math.abs(current.left - left) < 0.5 &&
      current.maxWidth === (naturalWidth > widest ? widest : null) &&
      current.maxHeight === maxHeight
        ? current
        : { top, left, maxWidth: naturalWidth > widest ? widest : null, maxHeight },
    );
  }, []);

  useLayoutEffect(() => {
    if (!pickerOpen) return;
    place();
  }, [pickerOpen, place]);

  // Runs after the placement above has been applied and the panel is visible, which is the
  // first moment it can actually take focus.
  useLayoutEffect(() => {
    if (!pickerOpen || !placement || !focusFirstOnOpen.current) return;
    focusFirstOnOpen.current = false;
    firstOptionRef.current?.focus();
  }, [pickerOpen, placement]);

  // A fixed panel does not follow its trigger, so it is re-placed whenever the page or a
  // panel scrolls under it.
  useEffect(() => {
    if (!pickerOpen) return;
    const onScroll = () => place();
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [pickerOpen, place]);

  useEffect(() => {
    if (!pickerOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setPickerOpen(false);
        setPlacement(null);
        triggerRef.current?.focus();
      }
    }
    function onPointerDown(event: MouseEvent | TouchEvent) {
      const target = event.target as Node | null;
      if (!target) return;
      if (pickerRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setPickerOpen(false);
      setPlacement(null);
      triggerRef.current?.focus();
    }
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [pickerOpen]);

  const pick = (kind: ReactionKind) => {
    const result = onPick(kind);
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      void (result as Promise<unknown>).then(closePicker, closePicker);
    } else {
      closePicker();
    }
  };

  const picker = pickerOpen
    ? createPortal(
        <div
          ref={pickerRef}
          role="group"
          aria-label={t('feed.reaction.picker')}
          style={{
            position: 'fixed',
            top: placement?.top ?? 0,
            left: placement?.left ?? 0,
            maxWidth: placement?.maxWidth ?? undefined,
            maxHeight: placement?.maxHeight ?? undefined,
            visibility: placement ? undefined : 'hidden',
          }}
          className="z-50 flex w-max flex-wrap items-center gap-1 overflow-y-auto rounded-xl border bg-surface-2 p-1 shadow-card"
        >
          {REACTION_KINDS.map((kind, index) => (
            <button
              key={kind}
              ref={index === 0 ? firstOptionRef : undefined}
              type="button"
              onClick={() => pick(kind)}
              aria-label={t(`feed.reaction.${kind}`)}
              aria-pressed={reaction === kind}
              className={cn(
                'flex h-11 w-11 items-center justify-center rounded-lg text-lg leading-none transition-transform hover:scale-105 focus-visible:scale-105',
                reaction === kind && 'bg-surface',
              )}
            >
              <span aria-hidden>{REACTION_GLYPHS[kind]}</span>
            </button>
          ))}
        </div>,
        document.body,
      )
    : null;

  return (
    <div className="relative inline-flex">
      <Button
        ref={triggerRef}
        size="sm"
        variant="ghost"
        className={cn(
          'gap-1.5',
          compact && 'h-11 min-w-11 px-1.5 text-[11px]',
          // --primary-text, not --primary: the trigger's label is text, and only the
          // text token clears AA against every theme's surface.
          reaction && 'text-[color:var(--primary-text)]',
        )}
        onClick={() => (pickerOpen ? closePicker() : openPicker())}
        aria-expanded={pickerOpen}
        aria-label={triggerLabel}
      >
        {compact ? (
          total > 0 ? (
            <span className="inline-flex items-center gap-1">
              <ReactionGlyphs counts={counts} />
              {total}
            </span>
          ) : (
            <>
              <Heart className="h-3 w-3" />
              {t('feed.react')}
            </>
          )
        ) : (
          <>
            {reaction ? (
              <span aria-hidden className="text-base leading-none">
                {REACTION_GLYPHS[reaction]}
              </span>
            ) : (
              <Heart className="h-4 w-4" />
            )}
            {total > 0 ? total : t('feed.react')}
          </>
        )}
      </Button>
      {picker}
    </div>
  );
}
