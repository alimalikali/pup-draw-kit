import type { ReactNode } from 'react';
import type { ToolId } from '../../engine';

const paw = (
  <g fill="currentColor" stroke="none">
    <ellipse cx="5.2" cy="11" rx="2" ry="2.7" />
    <ellipse cx="9.4" cy="6.4" rx="2.1" ry="2.9" />
    <ellipse cx="14.6" cy="6.4" rx="2.1" ry="2.9" />
    <ellipse cx="18.8" cy="11" rx="2" ry="2.7" />
    <path d="M12 11.5c-3 0-5.6 3.2-5.6 5.7 0 1.7 1.2 2.6 2.7 2.6 1.2 0 1.9-.6 2.9-.6s1.7.6 2.9.6c1.5 0 2.7-.9 2.7-2.6 0-2.5-2.6-5.7-5.6-5.700Z" />
  </g>
);

const ICONS = {
  select: <path d="M6 3.5 18.5 11l-5.7 1.600L9.8 18 6 3.500Z" />,
  pen: (
    <path d="M4 20l1-4.500L16 4.500a2 2 0 0 1 3 0l.5.500a2 2 0 0 1 0 3L8.5 19 4 20ZM14 6.5 17.5 10" />
  ),
  highlighter: <path d="m9 14.5 7.5-10 4 3-7.5 10-4.5.5.5-3.500ZM4 21h16" />,
  eraser: (
    <path d="m8 19.5-4-4a1.5 1.5 0 0 1 0-2l8.5-8.500a1.5 1.5 0 0 1 2 0l5 5a1.5 1.5 0 0 1 0 2L12 19.500H8Zm0-10 7 7M12 19.500h8" />
  ),
  text: <path d="M5 7V5h14v2M12 5v14M9 19h6" />,
  line: <path d="M5 19 19 5" />,
  arrow: <path d="M5 19 19 5M10 5h9v9" />,
  connector: <path d="M3 4h6v6H3zM15 14h6v6h-6zM9 7h4a2 2 0 0 1 2 2v5" />,
  rectangle: <rect x="4" y="6" width="16" height="12" rx="1" />,
  ellipse: <ellipse cx="12" cy="12" rx="8.5" ry="6.5" />,
  diamond: <path d="m12 4 8.5 8-8.5 8-8.5-8L12 4Z" />,
  laser: (
    <>
      <circle cx="12" cy="12" r="2.5" fill="currentColor" />
      <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.600l2.2 2.200M16.2 16.200l2.2 2.200M18.4 5.600l-2.2 2.200M7.8 16.200l-2.2 2.2" />
    </>
  ),
  fade: (
    <>
      <path d="M4 16c2.5-6 5-6 6.5-2" />
      <path d="M12 16.500c1 1.5 2.5 1 3.5-1" strokeDasharray="1.5 2.5" />
      <path d="M17 12.500c1-1.5 2-2 3.5-2" strokeDasharray="1 3" />
    </>
  ),
  board: <path d="M3 4h18M4.5 4v11h15V4M12 15v2M8 21l4-4 4 4" />,
  undo: <path d="M8 5 4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11h-3" />,
  redo: <path d="m16 5 4 4-4 4M20 9H10a5.5 5.5 0 0 0 0 11h3" />,
  clear: <path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10.5 11v5M13.5 11v5" />,
  screenshot: <path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M9 9h6v6H9z" />,
  more: (
    <g fill="currentColor" stroke="none">
      <circle cx="5.5" cy="12" r="1.7" />
      <circle cx="12" cy="12" r="1.7" />
      <circle cx="18.5" cy="12" r="1.7" />
    </g>
  ),
  passthrough: (
    <path d="M12 3v3M4.5 6.500l2 2M3 13h3M19.5 6.500l-2 2M10 10l9 4-3.8 1.300L14 19l-4-9Z" />
  ),
  paw,
} satisfies Record<ToolId, ReactNode> & Record<string, ReactNode>;

export type IconName = keyof typeof ICONS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  );
}
