import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export interface ContextMenuItem {
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  variant?: 'default' | 'primary' | 'destructive';
  dividerBefore?: boolean;
}

export function ContextMenu({
  position,
  items,
  onClose,
}: {
  position: { x: number; y: number } | null;
  items: ContextMenuItem[];
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ left: number; top: number }>({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!position) return;
    const width = menuRef.current?.offsetWidth || 224;
    const height = menuRef.current?.offsetHeight || Math.min(items.length * 36 + 16, 420);
    const left = Math.min(position.x, Math.max(8, window.innerWidth - width - 12));
    const top = Math.min(position.y, Math.max(8, window.innerHeight - height - 12));
    setCoords({ left, top });
  }, [position, items.length]);

  useEffect(() => {
    if (!position) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onScroll = () => onClose();

    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [position, onClose]);

  if (!position || items.length === 0) return null;

  return (
    <div
      ref={menuRef}
      role="menu"
      style={{ left: coords.left, top: coords.top }}
      className="fixed z-50 w-56 rounded-xl border border-border bg-card p-1.5 text-xs shadow-2xl"
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item, idx) => (
        <React.Fragment key={`${item.label}-${idx}`}>
          {item.dividerBefore && <div className="my-1 border-t border-border" />}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              item.onClick();
            }}
            className={cn(
              'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left font-medium transition-colors',
              item.variant === 'destructive'
                ? 'text-destructive hover:bg-destructive/10'
                : item.variant === 'primary'
                ? 'text-primary hover:bg-primary/10'
                : 'text-foreground hover:bg-muted'
            )}
          >
            {item.icon && <span className="shrink-0">{item.icon}</span>}
            <span className="truncate">{item.label}</span>
          </button>
        </React.Fragment>
      ))}
    </div>
  );
}
