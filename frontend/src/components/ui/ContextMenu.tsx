import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

export interface MenuCommand {
  id: string;
  label: string;
  icon?: ReactNode;
  /** A keyboard hint, shown on a wide screen only. */
  shortcut?: string;
  tone?: 'danger';
  disabled?: boolean;
  onSelect: () => void;
}

export interface MenuGroup {
  /** A short heading, for a long menu. */
  label?: string;
  commands: MenuCommand[];
}

export interface MenuRequest {
  groups: MenuGroup[];
  /** The item's own name, used as the sheet's heading. */
  title?: string;
  x?: number;
  y?: number;
}

interface ContextMenuApi {
  open: (request: MenuRequest) => void;
  close: () => void;
}

const ContextMenuContext = createContext<ContextMenuApi | null>(null);

/** True on a touch-first device, where the menu is a sheet rather than a popover. */
function useCoarsePointer() {
  const [coarse, setCoarse] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches,
  );
  useEffect(() => {
    const query = window.matchMedia('(pointer: coarse)');
    const listener = () => setCoarse(query.matches);
    query.addEventListener('change', listener);
    return () => query.removeEventListener('change', listener);
  }, []);
  return coarse;
}

/**
 * One context menu for the whole app.
 *
 * A right click on a wide screen and a long press on a phone open the same menu:
 * a popover anchored to the pointer on desktop, a sheet from the bottom edge on a
 * touch screen. The commands belong to the thing that was pressed, so the caller
 * hands in groups and never draws a menu itself.
 */
export function ContextMenuProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<MenuRequest | null>(null);
  const close = useCallback(() => setRequest(null), []);
  const value = useMemo<ContextMenuApi>(() => ({ open: setRequest, close }), [close]);

  return (
    <ContextMenuContext.Provider value={value}>
      {children}
      {request ? <MenuLayer request={request} onClose={close} /> : null}
    </ContextMenuContext.Provider>
  );
}

const NO_MENU: ContextMenuApi = { open: () => {}, close: () => {} };

/**
 * A component that can open a menu, even when no host is mounted: a card rendered
 * on its own (a test, a landing page) simply has no menu rather than crashing.
 */
export function useContextMenu(): ContextMenuApi {
  return useContext(ContextMenuContext) ?? NO_MENU;
}

function MenuLayer({ request, onClose }: { request: MenuRequest; onClose: () => void }) {
  const coarse = useCoarsePointer();
  const panelRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);

  const commands = request.groups.flatMap((group) => group.commands).filter((command) => !command.disabled);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        setIndex((current) => (current + 1) % Math.max(commands.length, 1));
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setIndex((current) => (current - 1 + commands.length) % Math.max(commands.length, 1));
      } else if (event.key === 'Enter') {
        event.preventDefault();
        const command = commands[index];
        if (command) {
          onClose();
          command.onSelect();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [commands, index, onClose]);

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  // The popover is placed at the pointer, then pushed back inside the window so a
  // right click near an edge does not open a menu half off the screen.
  const style = useMemo(() => {
    if (coarse) return undefined;
    const width = 260;
    const height = Math.min(48 * commands.length + 24 * request.groups.length + 16, 420);
    const x = Math.min(request.x ?? 0, window.innerWidth - width - 12);
    const y = Math.min(request.y ?? 0, window.innerHeight - height - 12);
    return { left: Math.max(12, x), top: Math.max(12, y), width };
  }, [coarse, commands.length, request.groups.length, request.x, request.y]);

  let flatIndex = -1;

  const body = request.groups.map((group, groupIndex) => (
    <div key={group.label ?? groupIndex} className={cn(groupIndex > 0 && 'mt-1 border-t pt-1')}>
      {group.label ? (
        <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted">{group.label}</p>
      ) : null}
      {group.commands.map((command) => {
        flatIndex += 1;
        const current = flatIndex;
        return (
          <button
            key={command.id}
            type="button"
            role="menuitem"
            disabled={command.disabled}
            onMouseEnter={() => setIndex(current)}
            onClick={() => {
              onClose();
              command.onSelect();
            }}
            className={cn(
              'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-body transition-colors',
              command.tone === 'danger' ? 'text-[color:var(--danger)]' : 'text-text',
              current === index ? 'bg-surface-2' : 'bg-transparent',
              command.disabled && 'opacity-40',
            )}
          >
            <span className="grid h-5 w-5 shrink-0 place-items-center text-muted">{command.icon}</span>
            <span className="min-w-0 flex-1 truncate">{command.label}</span>
            {command.shortcut ? (
              <kbd className="hidden shrink-0 rounded border px-1.5 py-0.5 text-[10px] text-muted sm:block">
                {command.shortcut}
              </kbd>
            ) : null}
          </button>
        );
      })}
    </div>
  ));

  return createPortal(
    <div className="fixed inset-0 z-[70]">
      <button
        type="button"
        aria-label="Close"
        tabIndex={-1}
        className={cn('absolute inset-0 cursor-default', coarse && 'sheet-scrim')}
        onClick={onClose}
      />
      {coarse ? (
        <div className="sheet absolute inset-x-0 bottom-0 pb-[calc(var(--safe-bottom)+12px)]" role="menu">
          <div className="sheet-grabber" />
          {request.title ? (
            <p className="truncate px-4 pb-1 pt-2 text-title-sm font-semibold">{request.title}</p>
          ) : null}
          <div ref={panelRef} tabIndex={-1} className="max-h-[70vh] overflow-y-auto px-2 pb-2 outline-none">
            {body}
          </div>
        </div>
      ) : (
        <div
          ref={panelRef}
          tabIndex={-1}
          role="menu"
          style={style}
          className="absolute max-h-[70vh] overflow-y-auto rounded-2xl border bg-surface p-1 shadow-raised outline-none"
        >
          {body}
        </div>
      )}
    </div>,
    document.body,
  );
}

/**
 * Long press, for the devices that have no right button.
 *
 * A press that turns into a scroll is not a long press: the timer is dropped as
 * soon as the finger travels more than 10px, and the browser's own menu is
 * suppressed only on the element that asked for this one.
 */
export function useLongPress(onLongPress: (position: { x: number; y: number }) => void, delay = 450) {
  const timer = useRef<number | null>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);

  const clear = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    origin.current = null;
  }, []);

  useEffect(() => clear, [clear]);

  return useMemo(
    () => ({
      onContextMenu: (event: React.MouseEvent) => {
        event.preventDefault();
        onLongPress({ x: event.clientX, y: event.clientY });
      },
      onPointerDown: (event: React.PointerEvent) => {
        if (event.pointerType === 'mouse') return;
        origin.current = { x: event.clientX, y: event.clientY };
        timer.current = window.setTimeout(() => {
          timer.current = null;
          onLongPress({ x: event.clientX, y: event.clientY });
        }, delay);
      },
      onPointerMove: (event: React.PointerEvent) => {
        if (!origin.current) return;
        const moved = Math.hypot(event.clientX - origin.current.x, event.clientY - origin.current.y);
        if (moved > 10) clear();
      },
      onPointerUp: clear,
      onPointerCancel: clear,
      onPointerLeave: clear,
    }),
    [clear, delay, onLongPress],
  );
}
