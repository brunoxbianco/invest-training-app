import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface InfoTooltipProps {
  title?: string;
  content: string;
  align?: 'left' | 'right';
}

const TOOLTIP_WIDTH = 256;
const VIEWPORT_PADDING = 12;

/**
 * Compact circular (i) indicator that renders a viewport-clamped floating tooltip via portal,
 * so it is never clipped by scrollable sidebars or pushed off-screen.
 */
export function InfoTooltip({ title, content, align = 'right' }: InfoTooltipProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; placeAbove: boolean } | null>(
    null,
  );

  function openTooltip() {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();

    let left = align === 'right' ? rect.right - TOOLTIP_WIDTH : rect.left;
    const maxLeft = window.innerWidth - TOOLTIP_WIDTH - VIEWPORT_PADDING;
    left = Math.max(VIEWPORT_PADDING, Math.min(left, maxLeft));

    const placeAbove = rect.bottom + 140 > window.innerHeight;
    const top = placeAbove ? rect.top - 8 : rect.bottom + 8;

    setCoords({ top, left, placeAbove });
  }

  function closeTooltip() {
    setCoords(null);
  }

  return (
    <span
      className="relative inline-flex items-center"
      onMouseEnter={openTooltip}
      onMouseLeave={closeTooltip}
    >
      <button
        ref={triggerRef}
        type="button"
        onFocus={openTooltip}
        onBlur={closeTooltip}
        aria-label={title ?? 'Info'}
        className="flex h-4 w-4 items-center justify-center rounded-full border border-line bg-surface text-[10px] font-bold text-dim transition hover:border-acc hover:text-acc"
      >
        i
      </button>

      {coords &&
        createPortal(
          <div
            role="tooltip"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: TOOLTIP_WIDTH,
              transform: coords.placeAbove ? 'translateY(-100%)' : undefined,
            }}
            className="pointer-events-none z-[9999] rounded-lg border border-line bg-surface p-3 text-left text-xs leading-relaxed text-fg shadow-2xl"
          >
            {title && <div className="mb-1 font-semibold text-acc">{title}</div>}
            <p className="text-dim">{content}</p>
          </div>,
          document.body,
        )}
    </span>
  );
}
