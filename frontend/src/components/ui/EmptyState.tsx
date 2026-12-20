import type { ReactNode } from 'react';

/**
 * An empty screen still has to look designed: a soft disc for the icon, one line of
 * what is missing and, when there is one, the way out of it. A dashed rectangle reads
 * as a placeholder; a filled surface reads as the app's own empty state.
 */
export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon?: ReactNode;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-3xl bg-surface px-6 py-14 text-center">
      {icon ? (
        <div className="grid h-14 w-14 place-items-center rounded-full bg-surface-2 text-muted">{icon}</div>
      ) : null}
      <p className="text-title-sm font-semibold">{title}</p>
      {body ? <p className="max-w-sm text-meta leading-relaxed text-muted">{body}</p> : null}
      {action ? <div className="mt-1">{action}</div> : null}
    </div>
  );
}
