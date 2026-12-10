import { useState } from 'react';

interface InfoTooltipProps {
  title?: string;
  content: string;
  align?: 'left' | 'right';
}

/**
 * Compact circular (i) indicator that displays a floating explanation on hover or focus.
 */
export function InfoTooltip({ title, content, align = 'left' }: InfoTooltipProps) {
  const [open, setOpen] = useState(false);

  return (
    <span
      className="relative inline-flex items-center"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        aria-label={title ?? 'Info'}
        className="flex h-4 w-4 items-center justify-center rounded-full border border-slate-600 bg-slate-900 text-[10px] font-bold text-slate-300 transition hover:border-emerald-500 hover:text-emerald-300 focus:border-emerald-500 focus:outline-none"
      >
        i
      </button>

      {open && (
        <div
          role="tooltip"
          className={`pointer-events-none absolute top-5 z-50 w-64 rounded-lg border border-slate-700 bg-[#0b0f17] p-3 text-left text-xs leading-relaxed text-slate-200 shadow-2xl ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {title && <div className="mb-1 font-semibold text-emerald-400">{title}</div>}
          <p className="text-slate-300">{content}</p>
        </div>
      )}
    </span>
  );
}
