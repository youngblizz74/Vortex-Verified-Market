import React from 'react';

export type PencilAccent = 'graphite' | 'emerald' | 'amber' | 'rose';

const ACCENT_STROKE: Record<PencilAccent, string> = {
  graphite: 'text-[#D6CFC2]',
  emerald: 'text-[#6EE7B7]',
  amber: 'text-[#FCD34D]',
  rose: 'text-[#FDA4AF]',
};

/**
 * Hand-drawn double-stroke pencil sketch border with slight organic wobble
 * and crossed corner tick marks like an architect's / artist's notebook box.
 */
export function PencilSketchFrame({
  accent = 'graphite',
  className = '',
}: {
  accent?: PencilAccent;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 400 140"
      preserveAspectRatio="none"
      className={`pointer-events-none absolute inset-0 w-full h-full ${ACCENT_STROKE[accent]} ${className}`}
      fill="none"
    >
      {/* Primary dark graphite sketch rectangle with slight hand-drawn curve */}
      <path
        d="M 8 6 Q 198 3 392 7 Q 396 72 393 133 Q 204 137 7 134 Q 4 68 8 6 Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeOpacity="0.62"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      {/* Secondary faint double-pass pencil stroke slightly offset */}
      <path
        d="M 5 10 Q 202 7 395 4 M 390 12 Q 393 74 391 136 M 395 131 Q 195 134 4 131 M 10 135 Q 7 70 11 4"
        stroke="currentColor"
        strokeWidth="0.95"
        strokeOpacity="0.28"
        strokeDasharray="6 3 18 2"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      {/* Extended hand-drawn corner cross marks */}
      <path
        d="M 2 7 L 16 6 M 7 2 L 6 15 M 384 6 L 398 7 M 393 2 L 394 15 M 2 133 L 16 134 M 7 125 L 6 138 M 384 134 L 398 133 M 393 125 L 394 138"
        stroke="currentColor"
        strokeWidth="1.15"
        strokeOpacity="0.45"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/**
 * Hand-drawn pencil SVG emblem (wooden pencil with graphite nib + sketch trail).
 */
export function PencilSketchIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 32 32"
      fill="none"
      className={className}
    >
      {/* Sketch doodle trail */}
      <path
        d="M3 27 Q 9 25 14 27 T 25 26"
        stroke="#D6CFC2"
        strokeOpacity="0.45"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeDasharray="2.5 2.5"
      />
      {/* Pencil body */}
      <path
        d="M8.5 20.5 L21.8 7.2 Q22.8 6.2 23.8 7.2 L25.8 9.2 Q26.8 10.2 25.8 11.2 L12.5 24.5 L6.5 26 Z"
        fill="#F6D365"
        fillOpacity="0.22"
        stroke="#F6E3BA"
        strokeWidth="1.6"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {/* Wood collar & graphite tip */}
      <path
        d="M8.7 20.3 L12.7 24.3 M6.5 26 L9.1 25.2 L7.8 23.9 Z"
        stroke="#F6E3BA"
        fill="#E5E0D5"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Ferrule & eraser band */}
      <path
        d="M19.6 9.4 L23.6 13.4 M21.2 7.8 L25.2 11.8"
        stroke="#FDA4AF"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      {/* Center graphite flute line */}
      <path
        d="M11 22 L21.5 11.5"
        stroke="#F6E3BA"
        strokeOpacity="0.55"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Hand-sketched wavy graphite underline.
 */
export function PencilUnderline({ className = 'w-28 h-2.5' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 140 10"
      preserveAspectRatio="none"
      fill="none"
      className={className}
    >
      <path
        d="M 2 6 Q 36 2 70 6 T 138 5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeOpacity="0.55"
        strokeLinecap="round"
      />
      <path
        d="M 6 8 Q 42 5 76 8 T 134 7"
        stroke="currentColor"
        strokeWidth="0.9"
        strokeOpacity="0.3"
        strokeLinecap="round"
      />
    </svg>
  );
}
