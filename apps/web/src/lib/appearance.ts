import { useEffect, useMemo } from 'react';
import {
  DEFAULT_APPEARANCE_SETTINGS,
  type AccentPalette,
  type AppearanceSettings,
  type BackgroundPreset,
  type CardSurfaceStyle,
  type RatingBarStyle,
  type WordFontStyle,
} from '@yesword/shared';
import { useAuthStore } from '../store/useAuthStore';
import { useCustomWallpaperUrl } from './wallpaperDb';

export const APPEARANCE_STORAGE_KEY = 'yesword-appearance-v1';

export interface AccentPaletteMeta {
  key: AccentPalette;
  label: string;
  desc: string;
  lightSwatch: string;
  lightHover: string;
  darkSwatch: string;
  darkHover: string;
}

export const ACCENT_PALETTES: AccentPaletteMeta[] = [
  {
    key: 'terracotta',
    label: '陶土赤褐',
    desc: 'Claude 经典暖调',
    lightSwatch: '#D97757',
    lightHover: '#C46344',
    darkSwatch: '#DE8465',
    darkHover: '#E7967A',
  },
  {
    key: 'sage',
    label: '松烟青绿',
    desc: '静谧舒缓久读',
    lightSwatch: '#3D6B59',
    lightHover: '#315848',
    darkSwatch: '#5C967F',
    darkHover: '#6EA991',
  },
  {
    key: 'indigo',
    label: '黛青靛蓝',
    desc: '沉静书斋质感',
    lightSwatch: '#3E5C76',
    lightHover: '#314A60',
    darkSwatch: '#6B8FAD',
    darkHover: '#7FA3C0',
  },
  {
    key: 'plum',
    label: '绛梅紫褐',
    desc: '温雅微醺人文',
    lightSwatch: '#7D4E57',
    lightHover: '#683E46',
    darkSwatch: '#AD7680',
    darkHover: '#BF8993',
  },
  {
    key: 'ink',
    label: '极简纯墨',
    desc: '零色彩极粹专注',
    lightSwatch: '#2B2A28',
    lightHover: '#141413',
    darkSwatch: '#78736A',
    darkHover: '#8F8A80',
  },
];

export interface BackgroundPresetMeta {
  key: BackgroundPreset;
  label: string;
  subtitle: string;
  lightGradient: string;
  darkGradient: string;
}

export const BACKGROUND_PRESETS: BackgroundPresetMeta[] = [
  {
    key: 'none',
    label: '原版纯色',
    subtitle: '纯粹纸面',
    lightGradient: 'linear-gradient(135deg, #FAF9F5 0%, #F0EEE6 100%)',
    darkGradient: 'linear-gradient(135deg, #1A1917 0%, #24231F 100%)',
  },
  {
    key: 'warm-mist',
    label: '晨光暖雾',
    subtitle: '柔金杏雾',
    lightGradient:
      'radial-gradient(circle at 18% 22%, rgba(235, 187, 148, 0.48) 0%, transparent 52%), radial-gradient(circle at 82% 28%, rgba(217, 119, 87, 0.24) 0%, transparent 48%), radial-gradient(circle at 55% 86%, rgba(226, 207, 179, 0.52) 0%, transparent 56%), linear-gradient(145deg, #FBF8F1 0%, #F3EBE0 52%, #EFE5D8 100%)',
    darkGradient:
      'radial-gradient(circle at 18% 22%, rgba(164, 108, 72, 0.32) 0%, transparent 54%), radial-gradient(circle at 84% 26%, rgba(196, 114, 82, 0.2) 0%, transparent 48%), radial-gradient(circle at 50% 88%, rgba(112, 86, 62, 0.26) 0%, transparent 56%), linear-gradient(145deg, #1E1B18 0%, #231E19 52%, #191714 100%)',
  },
  {
    key: 'sage-breeze',
    label: '松间清风',
    subtitle: '淡茶浅岚',
    lightGradient:
      'radial-gradient(circle at 22% 20%, rgba(168, 198, 182, 0.46) 0%, transparent 52%), radial-gradient(circle at 80% 76%, rgba(195, 207, 188, 0.5) 0%, transparent 54%), radial-gradient(circle at 75% 18%, rgba(232, 224, 205, 0.55) 0%, transparent 48%), linear-gradient(150deg, #F6F8F4 0%, #EBF1EB 55%, #E7EDE6 100%)',
    darkGradient:
      'radial-gradient(circle at 20% 24%, rgba(69, 117, 98, 0.34) 0%, transparent 54%), radial-gradient(circle at 82% 76%, rgba(86, 116, 98, 0.26) 0%, transparent 52%), radial-gradient(circle at 76% 18%, rgba(92, 99, 82, 0.22) 0%, transparent 46%), linear-gradient(150deg, #171C19 0%, #1C231F 54%, #161A18 100%)',
  },
  {
    key: 'kyoto-dusk',
    label: '京都暮色',
    subtitle: '晚霞浅绯',
    lightGradient:
      'radial-gradient(circle at 24% 24%, rgba(226, 162, 144, 0.46) 0%, transparent 52%), radial-gradient(circle at 78% 22%, rgba(203, 166, 179, 0.38) 0%, transparent 48%), radial-gradient(circle at 60% 85%, rgba(234, 196, 160, 0.44) 0%, transparent 55%), linear-gradient(145deg, #FAF4F0 0%, #F2E5DF 54%, #ECE1DF 100%)',
    darkGradient:
      'radial-gradient(circle at 22% 22%, rgba(164, 92, 82, 0.32) 0%, transparent 54%), radial-gradient(circle at 78% 24%, rgba(126, 84, 102, 0.3) 0%, transparent 50%), radial-gradient(circle at 55% 88%, rgba(154, 104, 72, 0.22) 0%, transparent 55%), linear-gradient(145deg, #1E191A 0%, #261E20 52%, #1B1718 100%)',
  },
  {
    key: 'nordic-sea',
    label: '静海晨蓝',
    subtitle: '冷雾灰蓝',
    lightGradient:
      'radial-gradient(circle at 20% 22%, rgba(162, 189, 212, 0.46) 0%, transparent 52%), radial-gradient(circle at 80% 72%, rgba(182, 200, 210, 0.45) 0%, transparent 54%), radial-gradient(circle at 72% 16%, rgba(229, 227, 218, 0.56) 0%, transparent 48%), linear-gradient(150deg, #F5F7F9 0%, #E9EFF4 55%, #E3EAF0 100%)',
    darkGradient:
      'radial-gradient(circle at 20% 24%, rgba(66, 104, 134, 0.36) 0%, transparent 54%), radial-gradient(circle at 82% 74%, rgba(78, 102, 118, 0.28) 0%, transparent 52%), radial-gradient(circle at 74% 18%, rgba(92, 98, 104, 0.2) 0%, transparent 45%), linear-gradient(150deg, #161A1E 0%, #1B2229 54%, #15191D 100%)',
  },
  {
    key: 'ink-night',
    label: '墨夜星岚',
    subtitle: '烟墨月影',
    lightGradient:
      'radial-gradient(circle at 22% 20%, rgba(156, 152, 146, 0.38) 0%, transparent 52%), radial-gradient(circle at 78% 76%, rgba(130, 142, 156, 0.36) 0%, transparent 54%), radial-gradient(circle at 70% 18%, rgba(206, 198, 184, 0.44) 0%, transparent 48%), linear-gradient(145deg, #F3F2EE 0%, #E7E5DF 54%, #DFDDD7 100%)',
    darkGradient:
      'radial-gradient(circle at 22% 22%, rgba(84, 96, 118, 0.34) 0%, transparent 52%), radial-gradient(circle at 80% 78%, rgba(110, 96, 86, 0.28) 0%, transparent 52%), radial-gradient(circle at 72% 16%, rgba(68, 72, 82, 0.3) 0%, transparent 46%), linear-gradient(145deg, #141518 0%, #1B1D22 52%, #151517 100%)',
  },
  {
    key: 'custom',
    label: '本地图片',
    subtitle: '自选相册',
    lightGradient: 'linear-gradient(135deg, #EFECE3 0%, #E3DDD0 100%)',
    darkGradient: 'linear-gradient(135deg, #272521 0%, #1F1E1B 100%)',
  },
];

export const WORD_FONT_OPTIONS: {
  key: WordFontStyle;
  label: string;
  desc: string;
  sampleClass: string;
}[] = [
  { key: 'serif', label: '杂志衬线', desc: 'Newsreader 典雅书卷', sampleClass: 'font-serif-editorial' },
  { key: 'sans', label: '瑞士无衬线', desc: 'Inter 现代清晰', sampleClass: 'font-sans' },
  { key: 'mono', label: '打字机等宽', desc: 'JetBrains 拼写利器', sampleClass: 'font-mono-num' },
];

export const CARD_SURFACE_OPTIONS: {
  key: CardSurfaceStyle;
  label: string;
  desc: string;
}[] = [
  { key: 'editorial', label: '温润纸面', desc: '经典微影圆角' },
  { key: 'minimal', label: '极简线框', desc: '利落直角无阴影' },
  { key: 'soft', label: '柔润圆角', desc: '大圆角轻悬浮' },
];

export const RATING_STYLE_OPTIONS: {
  key: RatingBarStyle;
  label: string;
  desc: string;
}[] = [
  { key: 'cards', label: '经典四格卡片', desc: '重来/模糊/认识/很熟' },
  { key: 'pills', label: '极简胶囊条', desc: '紧凑横排高留白' },
  { key: 'three-way', label: '精炼三键（不背风）', desc: '不认识 / 模糊 / 认识' },
];

export function readCachedAppearance(): AppearanceSettings {
  try {
    const raw = localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) return DEFAULT_APPEARANCE_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppearanceSettings>;
    return {
      ...DEFAULT_APPEARANCE_SETTINGS,
      ...parsed,
    };
  } catch {
    return DEFAULT_APPEARANCE_SETTINGS;
  }
}

export function applyAppearanceToDocument(
  appearance: AppearanceSettings,
  hasCustomWallpaper = false
) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  const hasActiveBg =
    appearance.backgroundPreset !== 'none' &&
    (appearance.backgroundPreset !== 'custom' || hasCustomWallpaper);

  root.dataset.accent = appearance.accentPalette || 'terracotta';
  root.dataset.wordFont = appearance.wordFont || 'serif';
  root.dataset.cardSurface = appearance.cardSurface || 'editorial';
  root.dataset.hasBg = hasActiveBg ? 'true' : 'false';
  root.style.setProperty('--card-opacity', `${appearance.cardOpacity}%`);

  try {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(appearance));
  } catch {
    // ignore
  }
}

export function getPresetMeta(key: BackgroundPreset): BackgroundPresetMeta {
  return BACKGROUND_PRESETS.find((p) => p.key === key) ?? BACKGROUND_PRESETS[0];
}

export function useAppearance() {
  const userAppearance = useAuthStore((s) => s.user?.settings?.appearance);
  const customWallpaperUrl = useCustomWallpaperUrl();

  const appearance: AppearanceSettings = useMemo(() => {
    if (userAppearance) {
      return {
        ...DEFAULT_APPEARANCE_SETTINGS,
        ...userAppearance,
      };
    }
    return readCachedAppearance();
  }, [userAppearance]);

  const hasActiveBackdrop =
    appearance.backgroundPreset !== 'none' &&
    (appearance.backgroundPreset !== 'custom' || Boolean(customWallpaperUrl));

  useEffect(() => {
    applyAppearanceToDocument(appearance, Boolean(customWallpaperUrl));
  }, [appearance, customWallpaperUrl]);

  return {
    appearance,
    customWallpaperUrl,
    hasActiveBackdrop,
  };
}
