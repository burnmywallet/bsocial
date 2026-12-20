import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

type Tone = 'neutral' | 'success' | 'danger' | 'accent' | 'primary';

const tones: Record<Tone, string> = {
  neutral: 'border-border text-muted',
  success: 'border-transparent bg-[color:var(--success)]/15 text-[color:var(--success)]',
  danger: 'border-transparent bg-[color:var(--danger)]/15 text-[color:var(--danger)]',
  accent: 'border-transparent bg-[color:var(--accent)]/15 text-[color:var(--accent)]',
  primary: 'border-transparent bg-[color:var(--primary)]/15 text-[color:var(--primary-text)]',
};

export function Badge({
  children,
  tone = 'neutral',
  className,
}: {
  children: ReactNode;
  tone?: Tone;
  className?: string;
}) {
  return <span className={cn('chip border', tones[tone], className)}>{children}</span>;
}
