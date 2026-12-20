import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

interface ClickableCardProps {
  /** Where the card opens. The whole surface is the target, not a link inside it. */
  to: string;
  /** The card's own name, so the link is not announced as "link". */
  label: string;
  children: ReactNode;
  className?: string;
  /** A row inside a list is a div; a card of its own is an article. */
  as?: 'article' | 'div';
}

/**
 * A card that opens something.
 *
 * The whole surface is the click target: a link laid over the card at z-10, with
 * the content drawn above it and any control inside the card raised to z-20. That
 * keeps the markup valid (a link is never wrapped around a button), keeps the
 * card one tab stop with a visible focus ring, and leaves the like, comment, save
 * and menu buttons working on their own without a click reaching the card.
 *
 * A screen that needs a control inside the card gives that control `relative z-20`.
 */
export function ClickableCard({ to, label, children, className, as = 'article' }: ClickableCardProps) {
  const Root = as;
  return (
    <Root className={cn('card-clickable relative overflow-hidden', className)}>
      <Link
        to={to}
        aria-label={label}
        className="absolute inset-0 z-10 rounded-[inherit] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--primary)]"
      />
      <div className="relative">{children}</div>
    </Root>
  );
}
