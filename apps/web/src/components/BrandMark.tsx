import React from 'react';

interface BrandMarkProps {
  size?: number;
  className?: string;
}

export const BrandMark: React.FC<BrandMarkProps> = ({ size = 28, className = '' }) => {
  return (
    <img
      src="/icon-192.png"
      alt="YESword"
      width={size}
      height={size}
      decoding="async"
      className={`rounded-[22%] object-cover border border-[var(--border-hairline)] shadow-[0_1px_2px_rgba(31,30,29,0.06)] select-none ${className}`}
      style={{ width: size, height: size }}
    />
  );
};
