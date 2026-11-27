import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Palette,
  Sun,
  Moon,
  Monitor,
  Check,
  ImagePlus,
  Trash2,
  RotateCcw,
  Sparkles,
  Volume2,
  Loader2,
} from 'lucide-react';
import {
  DEFAULT_APPEARANCE_SETTINGS,
  type AppearanceSettings,
  type BackgroundPreset,
} from '@yesword/shared';
import {
  ACCENT_PALETTES,
  BACKGROUND_PRESETS,
  CARD_SURFACE_OPTIONS,
  RATING_STYLE_OPTIONS,
  WORD_FONT_OPTIONS,
  getPresetMeta,
  useAppearance,
} from '../lib/appearance';
import { clearCustomWallpaper, saveCustomWallpaper } from '../lib/wallpaperDb';
import { useTheme, type ThemePreference } from '../lib/theme';
import { api, ApiError } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';
import { toast } from '../store/useToastStore';

const MiniSwitchRow: React.FC<{
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ label, description, checked, onChange }) => (
  <div className="flex items-center justify-between gap-4 py-3">
    <div>
      <div className="text-sm font-medium text-[var(--ink-primary)]">{label}</div>
      <div className="text-xs text-[var(--ink-muted)] mt-0.5">{description}</div>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
        checked ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
      }`}
    >
      <span
        className={`block w-4.5 h-4.5 rounded-full bg-white shadow-xs transition-transform ${
          checked ? 'translate-x-[22px]' : 'translate-x-[3px]'
        }`}
      />
    </button>
  </div>
);

export const AppearanceStudio: React.FC = () => {
  const user = useAuthStore((s) => s.user);
  const updateUser = useAuthStore((s) => s.updateUser);
  const patchSettings = useAuthStore((s) => s.patchSettings);
  const { theme, isDark, setTheme } = useTheme();
  const { appearance, customWallpaperUrl } = useAppearance();

  const [uploading, setUploading] = useState(false);
  const [resetting, setResetting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const syncTimerRef = useRef<number | null>(null);
  const pendingPatchRef = useRef<Partial<AppearanceSettings>>({});

  useEffect(() => {
    return () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
    };
  }, []);

  const commitAppearancePatch = (
    partial: Partial<AppearanceSettings>,
    debounceMs = 0
  ) => {
    // 1. Instant 0ms local visual update
    patchSettings({ appearance: partial });

    // 2. Merge into pending server sync buffer
    pendingPatchRef.current = {
      ...pendingPatchRef.current,
      ...partial,
    };

    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }

    const flushToServer = async () => {
      const payload = pendingPatchRef.current;
      pendingPatchRef.current = {};
      if (Object.keys(payload).length === 0) return;
      try {
        const res = await api.updateMe({ settings: { appearance: payload } });
        updateUser(res.user);
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : '外观偏好同步失败');
      }
    };

    if (debounceMs > 0) {
      syncTimerRef.current = window.setTimeout(() => {
        syncTimerRef.current = null;
        void flushToServer();
      }, debounceMs);
    } else {
      void flushToServer();
    }
  };

  const handleSelectTheme = (next: ThemePreference) => {
    setTheme(next);
    patchSettings({ theme: next });
    api
      .updateMe({ settings: { theme: next } })
      .then((res) => updateUser(res.user))
      .catch(() => undefined);
  };

  const handleSelectBackground = (preset: BackgroundPreset) => {
    if (preset === 'custom' && !customWallpaperUrl) {
      fileInputRef.current?.click();
      return;
    }
    commitAppearancePatch({ backgroundPreset: preset });
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.warning('请选择 JPG、PNG 或 WebP 格式的图片文件');
      return;
    }

    setUploading(true);
    try {
      await saveCustomWallpaper(file);
      commitAppearancePatch({ backgroundPreset: 'custom' });
      toast.success('本地背景壁纸已启用并压缩保存在本机');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '处理壁纸图片失败');
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveCustomWallpaper = async () => {
    await clearCustomWallpaper();
    if (appearance.backgroundPreset === 'custom') {
      commitAppearancePatch({ backgroundPreset: 'none' });
    }
    toast.info('已移除本地背景图片');
  };

  const handleResetDefaults = async () => {
    if (resetting) return;
    setResetting(true);
    try {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
      pendingPatchRef.current = {};
      patchSettings({ appearance: DEFAULT_APPEARANCE_SETTINGS });
      const res = await api.updateMe({
        settings: { appearance: DEFAULT_APPEARANCE_SETTINGS },
      });
      updateUser(res.user);
      toast.success('已恢复默认 Claude 温润外观');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : '重置外观失败');
    } finally {
      setResetting(false);
    }
  };

  const activePresetMeta = getPresetMeta(appearance.backgroundPreset);
  const previewHasBackdrop =
    appearance.backgroundPreset !== 'none' &&
    (appearance.backgroundPreset !== 'custom' || Boolean(customWallpaperUrl));

  const selectedTheme: ThemePreference = user?.settings?.theme ?? theme;
  const previewScrim = isDark
    ? `rgba(24, 23, 20, ${appearance.bgDim / 100})`
    : `rgba(250, 249, 245, ${appearance.bgDim / 100})`;

  const isNonDefault =
    appearance.accentPalette !== DEFAULT_APPEARANCE_SETTINGS.accentPalette ||
    appearance.wordFont !== DEFAULT_APPEARANCE_SETTINGS.wordFont ||
    appearance.cardSurface !== DEFAULT_APPEARANCE_SETTINGS.cardSurface ||
    appearance.ratingStyle !== DEFAULT_APPEARANCE_SETTINGS.ratingStyle ||
    appearance.backgroundPreset !== DEFAULT_APPEARANCE_SETTINGS.backgroundPreset ||
    appearance.bgBlur !== DEFAULT_APPEARANCE_SETTINGS.bgBlur ||
    appearance.bgDim !== DEFAULT_APPEARANCE_SETTINGS.bgDim ||
    appearance.cardOpacity !== DEFAULT_APPEARANCE_SETTINGS.cardOpacity ||
    appearance.showWordTags !== DEFAULT_APPEARANCE_SETTINGS.showWordTags ||
    appearance.showExtendedBreakdown !== DEFAULT_APPEARANCE_SETTINGS.showExtendedBreakdown;

  return (
    <section
      id="appearance"
      className="paper-card rounded-2xl p-5 sm:p-7 space-y-7 scroll-mt-20"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="font-serif-editorial text-xl font-medium text-[var(--ink-primary)]">
              外观与画布工坊
            </h2>
          </div>
          <p className="text-xs text-[var(--ink-muted)] mt-1">
            自由调配主题色盘、氛围壁纸、词头字体与卡片材质，所有改动即时生效并自动同步
          </p>
        </div>

        <button
          type="button"
          disabled={!isNonDefault || resetting}
          onClick={() => void handleResetDefaults()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors disabled:opacity-45"
        >
          <RotateCcw className={`w-3.5 h-3.5 ${resetting ? 'animate-spin' : ''}`} />
          恢复默认 Claude 外观
        </button>
      </div>

      {/* Live Mini Preview Diorama */}
      <div className="rounded-2xl overflow-hidden border border-[var(--border-hairline)] relative p-4 sm:p-6">
        {/* Live Backdrop inside preview */}
        {previewHasBackdrop ? (
          <div aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none">
            {appearance.backgroundPreset === 'custom' && customWallpaperUrl ? (
              <img
                src={customWallpaperUrl}
                alt=""
                className="w-full h-full object-cover scale-[1.06]"
                style={{ filter: `blur(${appearance.bgBlur}px)` }}
              />
            ) : (
              <div
                className="absolute inset-[-16px]"
                style={{
                  background: isDark
                    ? activePresetMeta.darkGradient
                    : activePresetMeta.lightGradient,
                  filter: appearance.bgBlur > 0 ? `blur(${appearance.bgBlur}px)` : undefined,
                }}
              />
            )}
            <div className="absolute inset-0" style={{ backgroundColor: previewScrim }} />
          </div>
        ) : (
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[var(--bg-canvas)] pointer-events-none"
          />
        )}

        {/* Preview Content */}
        <div className="relative z-10 max-w-md mx-auto space-y-2.5">
          <div className="flex items-center justify-between text-[10.5px] font-mono-num text-[var(--ink-muted)] px-0.5">
            <span>LIVE PREVIEW · 实时词卡预览</span>
            <span>{activePresetMeta.label}</span>
          </div>

          <div className="paper-card rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[var(--accent-soft)] text-[var(--accent)]">
                  新词初见
                </span>
                {appearance.showWordTags && (
                  <>
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] text-[var(--ink-muted)] bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                      GRE
                    </span>
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] text-[var(--ink-muted)] bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                      外刊精读
                    </span>
                  </>
                )}
              </div>
              <span className="inline-flex items-center gap-1 text-[10.5px] font-mono-num text-[var(--ink-muted)]">
                <Volume2 className="w-3 h-3 text-[var(--accent)]" /> /ɪˈfem.ər.əl/
              </span>
            </div>

            <div className="text-center py-0.5">
              <div className="font-word-display text-2xl sm:text-[28px] font-medium text-[var(--ink-primary)] leading-tight">
                ephemeral
              </div>
              <div className="mt-1 text-xs sm:text-[13px] text-[var(--ink-secondary)]">
                <span className="font-serif-editorial italic text-[var(--accent)] mr-1">adj.</span>
                短暂的；转瞬即逝的
              </div>
            </div>

            {appearance.showExtendedBreakdown && (
              <div className="rounded-lg bg-[var(--bg-subtle)]/80 border border-[var(--border-hairline)] px-3 py-2 text-[11px] text-[var(--ink-secondary)] flex items-center gap-1.5">
                <Sparkles className="w-3 h-3 text-[var(--accent)] shrink-0" />
                <span className="truncate">词源：epi-（在…之上）+ hemera（一天）→ 仅存一日的</span>
              </div>
            )}
          </div>

          {/* Live Mini FSRS Rating Bar Variant Preview */}
          {appearance.ratingStyle === 'pills' ? (
            <div className="grid grid-cols-4 gap-1.5">
              {[
                { label: '重来', interval: '1分', cls: 'text-[var(--clay)]' },
                { label: '模糊', interval: '10分', cls: 'text-[var(--ochre)]' },
                { label: '认识', interval: '1天', cls: 'text-[var(--sage)]' },
                { label: '很熟', interval: '4天', cls: 'text-[var(--accent)]' },
              ].map((b) => (
                <div
                  key={b.label}
                  className="paper-card rounded-full px-2 py-1.5 flex items-center justify-between text-[10.5px]"
                >
                  <span className="font-medium text-[var(--ink-primary)]">{b.label}</span>
                  <span className={`font-mono-num ${b.cls}`}>{b.interval}</span>
                </div>
              ))}
            </div>
          ) : appearance.ratingStyle === 'three-way' ? (
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: '不认识', interval: '1分钟', cls: 'bg-[var(--clay-soft)] text-[var(--clay)]' },
                { label: '模糊', interval: '10分钟', cls: 'bg-[var(--ochre-soft)] text-[var(--ochre)]' },
                { label: '认识', interval: '1天', cls: 'bg-[var(--sage-soft)] text-[var(--sage)]' },
              ].map((b) => (
                <div
                  key={b.label}
                  className="paper-card rounded-xl px-2 py-2 text-center space-y-1"
                >
                  <div className="text-xs font-medium text-[var(--ink-primary)]">{b.label}</div>
                  <span className={`inline-block px-1.5 py-0.5 rounded font-mono-num text-[10px] ${b.cls}`}>
                    {b.interval}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-1.5">
              {[
                { label: '重来', interval: '1分钟', cls: 'bg-[var(--clay-soft)] text-[var(--clay)]' },
                { label: '模糊', interval: '10分钟', cls: 'bg-[var(--ochre-soft)] text-[var(--ochre)]' },
                { label: '认识', interval: '1天', cls: 'bg-[var(--sage-soft)] text-[var(--sage)]' },
                { label: '很熟', interval: '4天', cls: 'bg-[var(--accent-soft)] text-[var(--accent)]' },
              ].map((b) => (
                <div key={b.label} className="paper-card rounded-xl px-2.5 py-2 space-y-1">
                  <div className="text-[11.5px] font-medium text-[var(--ink-primary)]">{b.label}</div>
                  <span className={`inline-block px-1.5 py-0.5 rounded font-mono-num text-[10px] ${b.cls}`}>
                    {b.interval}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Group 1: Light / Dark / System */}
      <div className="space-y-3">
        <div className="text-xs font-medium uppercase tracking-[0.1em] text-[var(--ink-muted)]">
          01 · 明暗基调
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {(
            [
              {
                key: 'light',
                label: '日间羊皮纸',
                desc: '#FAF9F5 温润纸感',
                icon: Sun,
                previewBg: '#FAF9F5',
                previewCard: '#FFFFFF',
                previewInk: '#1F1E1D',
              },
              {
                key: 'dark',
                label: '深焙暖炭',
                desc: '#1A1917 柔和夜读',
                icon: Moon,
                previewBg: '#1A1917',
                previewCard: '#252420',
                previewInk: '#F3F1EA',
              },
              {
                key: 'system',
                label: '跟随系统',
                desc: '随设备自动切换',
                icon: Monitor,
                previewBg: 'linear-gradient(135deg, #FAF9F5 50%, #1A1917 50%)',
                previewCard: '#F0EEE6',
                previewInk: '#D97757',
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = selectedTheme === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleSelectTheme(item.key)}
                className={`rounded-xl p-3 text-left border transition-all ${
                  active
                    ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/40 bg-[var(--accent-soft)]/35'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div
                  className="h-11 rounded-lg border border-black/10 p-1.5 flex flex-col justify-between mb-2.5"
                  style={{ background: item.previewBg }}
                >
                  <div className="flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
                    <span
                      className="h-1 w-8 rounded-full opacity-35"
                      style={{ backgroundColor: item.previewInk }}
                    />
                  </div>
                  <div
                    className="h-4 rounded border border-black/10"
                    style={{ backgroundColor: item.previewCard }}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs sm:text-[13px] font-medium text-[var(--ink-primary)] inline-flex items-center gap-1.5">
                    <Icon className="w-3.5 h-3.5 text-[var(--accent)]" />
                    {item.label}
                  </span>
                  {active && <Check className="w-3.5 h-3.5 text-[var(--accent)]" />}
                </div>
                <div className="text-[11px] text-[var(--ink-muted)] mt-0.5">{item.desc}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Group 2: DIY Background Canvas & Custom Wallpaper */}
      <div className="space-y-3.5 pt-5 border-t border-[var(--border-hairline)]">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="text-xs font-medium uppercase tracking-[0.1em] text-[var(--ink-muted)]">
            02 · DIY 背景画布与本地壁纸
          </div>
          <span className="text-[11px] text-[var(--ink-muted)]">
            本地图片压缩保存于浏览器 IndexedDB，不上传服务器
          </span>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => void handleFileChange(e)}
          className="hidden"
        />

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {BACKGROUND_PRESETS.filter((p) => p.key !== 'custom').map((preset) => {
            const active = appearance.backgroundPreset === preset.key;
            return (
              <button
                key={preset.key}
                type="button"
                onClick={() => handleSelectBackground(preset.key)}
                className={`rounded-xl p-2 text-left border transition-all ${
                  active
                    ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/40 bg-[var(--accent-soft)]/30'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div
                  className="h-14 rounded-lg border border-black/8 relative overflow-hidden mb-2"
                  style={{
                    background: isDark ? preset.darkGradient : preset.lightGradient,
                  }}
                >
                  {active && (
                    <span className="absolute top-1.5 right-1.5 w-4.5 h-4.5 rounded-full bg-[var(--accent)] text-white flex items-center justify-center shadow-xs">
                      <Check className="w-2.5 h-2.5" />
                    </span>
                  )}
                </div>
                <div className="text-xs font-medium text-[var(--ink-primary)] truncate">
                  {preset.label}
                </div>
                <div className="text-[10.5px] text-[var(--ink-muted)] truncate">
                  {preset.subtitle}
                </div>
              </button>
            );
          })}

          {/* Custom Local Wallpaper Card */}
          <div
            className={`rounded-xl p-2 border transition-all flex flex-col justify-between ${
              appearance.backgroundPreset === 'custom'
                ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/40 bg-[var(--accent-soft)]/30'
                : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
            }`}
          >
            <button
              type="button"
              disabled={uploading}
              onClick={() => handleSelectBackground('custom')}
              className="w-full text-left"
            >
              <div className="h-14 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] relative overflow-hidden mb-2 flex items-center justify-center">
                {customWallpaperUrl ? (
                  <>
                    <img
                      src={customWallpaperUrl}
                      alt="自定义背景缩略图"
                      className="w-full h-full object-cover"
                    />
                    {appearance.backgroundPreset === 'custom' && (
                      <span className="absolute top-1.5 right-1.5 w-4.5 h-4.5 rounded-full bg-[var(--accent)] text-white flex items-center justify-center shadow-xs">
                        <Check className="w-2.5 h-2.5" />
                      </span>
                    )}
                  </>
                ) : uploading ? (
                  <Loader2 className="w-4 h-4 text-[var(--accent)] animate-spin" />
                ) : (
                  <div className="flex flex-col items-center gap-0.5 text-[var(--ink-muted)]">
                    <ImagePlus className="w-4 h-4 text-[var(--accent)]" />
                    <span className="text-[10px]">上传图片</span>
                  </div>
                )}
              </div>
            </button>

            <div className="flex items-center justify-between gap-1">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--ink-primary)] truncate">
                  {customWallpaperUrl ? '本地壁纸' : '上传本地图片'}
                </div>
                <div className="text-[10.5px] text-[var(--ink-muted)] truncate">
                  {customWallpaperUrl ? '点击启用' : 'JPG/PNG/WebP'}
                </div>
              </div>

              {customWallpaperUrl && (
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="更换本地壁纸"
                    aria-label="更换本地壁纸"
                    className="p-1 rounded-md text-[var(--ink-muted)] hover:text-[var(--accent)] hover:bg-[var(--bg-subtle)] transition-colors"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRemoveCustomWallpaper()}
                    title="移除本地壁纸"
                    aria-label="移除本地壁纸"
                    className="p-1 rounded-md text-[var(--ink-muted)] hover:text-[var(--clay)] hover:bg-[var(--clay-soft)] transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Fine-Tuning Sliders when any backdrop is selected */}
        <AnimatePresence initial={false}>
          {appearance.backgroundPreset !== 'none' && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <div className="mt-2 rounded-xl bg-[var(--bg-subtle)]/75 border border-[var(--border-hairline)] p-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <div className="flex items-center justify-between text-xs mb-2">
                    <label htmlFor="bg-blur-slider" className="text-[var(--ink-secondary)]">
                      背景模糊度
                    </label>
                    <span className="font-mono-num text-[var(--ink-primary)] font-medium">
                      {appearance.bgBlur}px
                    </span>
                  </div>
                  <input
                    id="bg-blur-slider"
                    type="range"
                    min={0}
                    max={24}
                    step={1}
                    value={appearance.bgBlur}
                    onChange={(e) =>
                      commitAppearancePatch({ bgBlur: Number(e.target.value) }, 280)
                    }
                    className="w-full editorial-range"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-2">
                    <label htmlFor="bg-dim-slider" className="text-[var(--ink-secondary)]">
                      背景柔光遮罩
                    </label>
                    <span className="font-mono-num text-[var(--ink-primary)] font-medium">
                      {appearance.bgDim}%
                    </span>
                  </div>
                  <input
                    id="bg-dim-slider"
                    type="range"
                    min={0}
                    max={65}
                    step={1}
                    value={appearance.bgDim}
                    onChange={(e) =>
                      commitAppearancePatch({ bgDim: Number(e.target.value) }, 280)
                    }
                    className="w-full editorial-range"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-2">
                    <label htmlFor="card-opacity-slider" className="text-[var(--ink-secondary)]">
                      卡片轻透度
                    </label>
                    <span className="font-mono-num text-[var(--ink-primary)] font-medium">
                      {appearance.cardOpacity}%
                    </span>
                  </div>
                  <input
                    id="card-opacity-slider"
                    type="range"
                    min={65}
                    max={100}
                    step={1}
                    value={appearance.cardOpacity}
                    onChange={(e) =>
                      commitAppearancePatch({ cardOpacity: Number(e.target.value) }, 280)
                    }
                    className="w-full editorial-range"
                  />
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Group 3: Accent Color Palettes */}
      <div className="space-y-3 pt-5 border-t border-[var(--border-hairline)]">
        <div className="text-xs font-medium uppercase tracking-[0.1em] text-[var(--ink-muted)]">
          03 · 点缀主题色
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {ACCENT_PALETTES.map((pal) => {
            const active = appearance.accentPalette === pal.key;
            const swatch = isDark ? pal.darkSwatch : pal.lightSwatch;
            return (
              <button
                key={pal.key}
                type="button"
                onClick={() => commitAppearancePatch({ accentPalette: pal.key })}
                className={`rounded-xl p-3 text-left border transition-all ${
                  active
                    ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/40 bg-[var(--accent-soft)]/35'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span
                    className="w-5 h-5 rounded-full shadow-xs border border-black/10"
                    style={{ backgroundColor: swatch }}
                  />
                  {active && <Check className="w-3.5 h-3.5 text-[var(--accent)]" />}
                </div>
                <div className="text-xs font-medium text-[var(--ink-primary)]">{pal.label}</div>
                <div className="text-[10.5px] text-[var(--ink-muted)] mt-0.5 truncate">
                  {pal.desc}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Group 4: Component Style Variants */}
      <div className="space-y-5 pt-5 border-t border-[var(--border-hairline)]">
        <div className="text-xs font-medium uppercase tracking-[0.1em] text-[var(--ink-muted)]">
          04 · 组件样式定制
        </div>

        {/* 4a. Hero Word Typography */}
        <div className="space-y-2">
          <div className="text-xs font-medium text-[var(--ink-secondary)]">英文词头字体</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {WORD_FONT_OPTIONS.map((opt) => {
              const active = appearance.wordFont === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => commitAppearancePatch({ wordFont: opt.key })}
                  className={`rounded-xl px-3.5 py-3 text-left border transition-all flex items-center justify-between gap-3 ${
                    active
                      ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/40 bg-[var(--accent-soft)]/30'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--ink-primary)]">{opt.label}</div>
                    <div className="text-[11px] text-[var(--ink-muted)] truncate mt-0.5">
                      {opt.desc}
                    </div>
                  </div>
                  <span
                    className={`text-xl font-medium shrink-0 ${opt.sampleClass} ${
                      active ? 'text-[var(--accent)]' : 'text-[var(--ink-secondary)]'
                    }`}
                  >
                    Aa
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 4b. Card Surface & Corner Radius */}
        <div className="space-y-2">
          <div className="text-xs font-medium text-[var(--ink-secondary)]">卡片材质与圆角</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {CARD_SURFACE_OPTIONS.map((opt) => {
              const active = appearance.cardSurface === opt.key;
              const miniRadius =
                opt.key === 'minimal'
                  ? 'rounded-lg border-[var(--border-strong)] shadow-none'
                  : opt.key === 'soft'
                    ? 'rounded-2xl shadow-md'
                    : 'rounded-xl shadow-xs';
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => commitAppearancePatch({ cardSurface: opt.key })}
                  className={`rounded-xl px-3.5 py-3 text-left border transition-all flex items-center justify-between gap-3 ${
                    active
                      ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/40 bg-[var(--accent-soft)]/30'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--ink-primary)]">{opt.label}</div>
                    <div className="text-[11px] text-[var(--ink-muted)] truncate mt-0.5">
                      {opt.desc}
                    </div>
                  </div>
                  <span
                    className={`w-9 h-7 bg-[var(--bg-surface)] border border-[var(--border-hairline)] shrink-0 ${miniRadius}`}
                  />
                </button>
              );
            })}
          </div>
        </div>

        {/* 4c. FSRS Rating Bar Style */}
        <div className="space-y-2">
          <div className="text-xs font-medium text-[var(--ink-secondary)]">FSRS 评分栏样式</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {RATING_STYLE_OPTIONS.map((opt) => {
              const active = appearance.ratingStyle === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => commitAppearancePatch({ ratingStyle: opt.key })}
                  className={`rounded-xl px-3.5 py-3 text-left border transition-all space-y-2 ${
                    active
                      ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/40 bg-[var(--accent-soft)]/30'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--ink-primary)]">
                      {opt.label}
                    </span>
                    {active && <Check className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />}
                  </div>
                  {/* Tiny schematic wireframe */}
                  <div
                    className={`grid gap-1 ${
                      opt.key === 'three-way' ? 'grid-cols-3' : 'grid-cols-4'
                    }`}
                  >
                    {Array.from({ length: opt.key === 'three-way' ? 3 : 4 }).map((_, i) => (
                      <span
                        key={i}
                        className={`${
                          opt.key === 'pills' ? 'h-2.5 rounded-full' : 'h-4 rounded-md'
                        } bg-[var(--bg-surface)] border border-[var(--border-hairline)]`}
                      />
                    ))}
                  </div>
                  <div className="text-[11px] text-[var(--ink-muted)] truncate">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Group 5: Card Module Toggles */}
      <div className="pt-5 border-t border-[var(--border-hairline)]">
        <div className="text-xs font-medium uppercase tracking-[0.1em] text-[var(--ink-muted)] mb-1">
          05 · 词卡信息密度
        </div>
        <div className="divide-y divide-[var(--border-hairline)]">
          <MiniSwitchRow
            label="显示词条标签胶囊"
            description="在词卡顶部展示词书分类、考纲频次等小标签"
            checked={appearance.showWordTags}
            onChange={(next) => commitAppearancePatch({ showWordTags: next })}
          />
          <MiniSwitchRow
            label="展开词根与派生 / 近义扩展"
            description="关闭后展开词卡仅展示中英释义与个人笔记，极致纯粹聚焦"
            checked={appearance.showExtendedBreakdown}
            onChange={(next) => commitAppearancePatch({ showExtendedBreakdown: next })}
          />
        </div>
      </div>
    </section>
  );
};
