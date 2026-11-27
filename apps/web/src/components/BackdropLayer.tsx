import React from 'react';
import { getPresetMeta, useAppearance } from '../lib/appearance';
import { useTheme } from '../lib/theme';

export const BackdropLayer: React.FC = () => {
  const { appearance, customWallpaperUrl, hasActiveBackdrop } = useAppearance();
  const { isDark } = useTheme();

  if (!hasActiveBackdrop) {
    return null;
  }

  const preset = getPresetMeta(appearance.backgroundPreset);
  const scrimOpacity = Math.min(0.65, Math.max(0, appearance.bgDim / 100));
  const scrimColor = isDark
    ? `rgba(24, 23, 20, ${scrimOpacity})`
    : `rgba(250, 249, 245, ${scrimOpacity})`;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden select-none"
    >
      {appearance.backgroundPreset === 'custom' && customWallpaperUrl ? (
        <img
          src={customWallpaperUrl}
          alt=""
          className="w-full h-full object-cover scale-[1.06] transition-[filter] duration-200 will-change-transform"
          style={{ filter: `blur(${appearance.bgBlur}px)` }}
        />
      ) : (
        <div
          className="absolute inset-[-28px] transition-[filter,background] duration-300"
          style={{
            background: isDark ? preset.darkGradient : preset.lightGradient,
            filter: appearance.bgBlur > 0 ? `blur(${appearance.bgBlur}px)` : undefined,
          }}
        />
      )}

      {/* Subtle tactile paper grain overlay (keeps atmospheric gradients organic & restrained) */}
      <div
        className="absolute inset-0 opacity-[0.03] dark:opacity-[0.045]"
        style={{
          backgroundImage:
            'radial-gradient(rgba(31, 30, 29, 0.7) 0.5px, transparent 0.5px)',
          backgroundSize: '4px 4px',
        }}
      />

      {/* Readability scrim */}
      <div
        className="absolute inset-0 transition-colors duration-200"
        style={{ backgroundColor: scrimColor }}
      />
    </div>
  );
};
