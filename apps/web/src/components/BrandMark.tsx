import React from 'react';

interface BrandMarkProps {
  size?: number;
  className?: string;
}

export const BrandMark: React.FC<BrandMarkProps> = ({ size = 28, className = '' }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect
        width="128"
        height="128"
        rx="28"
        fill="var(--bg-surface)"
        stroke="var(--border-hairline)"
        strokeWidth="3"
      />
      <path
        d="M28 43C28 39.6863 30.6863 37 34 37H52C58.6274 37 64 42.3726 64 49V94C64 89.5817 60.4183 86 56 86H34C30.6863 86 28 83.3137 28 80V43Z"
        fill="var(--bg-sidebar)"
        stroke="var(--ink-primary)"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      <path
        d="M100 43C100 39.6863 97.3137 37 94 37H76C69.3726 37 64 42.3726 64 49V94C64 89.5817 67.5817 86 72 86H94C97.3137 86 100 83.3137 100 80V43Z"
        fill="var(--bg-surface)"
        stroke="var(--ink-primary)"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      <path
        d="M64 17C65.5 24.6 69 28.1 76.5 29.5C69 30.9 65.5 34.4 64 42C62.5 34.4 59 30.9 51.5 29.5C59 28.1 62.5 24.6 64 17Z"
        fill="var(--accent)"
      />
      <line
        x1="39"
        y1="55"
        x2="53"
        y2="55"
        stroke="var(--ink-primary)"
        strokeOpacity="0.35"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <line
        x1="39"
        y1="67"
        x2="51"
        y2="67"
        stroke="var(--ink-primary)"
        strokeOpacity="0.2"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <line
        x1="75"
        y1="55"
        x2="89"
        y2="55"
        stroke="var(--accent)"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <line
        x1="75"
        y1="67"
        x2="87"
        y2="67"
        stroke="var(--ink-primary)"
        strokeOpacity="0.24"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
};
