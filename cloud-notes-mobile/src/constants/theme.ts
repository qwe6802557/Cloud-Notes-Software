import { Platform, ViewStyle } from 'react-native';

/**
 * 囧人云笔记 · Cloud Notes Mobile 语义化设计 Token
 * 与 PC 端及 Stitch「Cloud Notes Mobile - Design System」100% 同源
 */
export const Daylight = {
  canvas: '#f8fafc',
  surface: '#ffffff',
  subtle: '#f1f5f9',
  inkPrimary: '#0f172a',
  inkBody: '#1e293b',
  inkSecondary: '#64748b',
  inkMuted: '#94a3b8',
  border: '#e2e8f0',
  borderStrong: '#cbd5e1',
  brandCta: '#0958d9',
  brandCtaHover: '#003eb3',
  brandAccent: '#1890ff',
  brandTint: '#eff6ff',
  brandSoft: '#dbeafe',
  brandInk: '#004785',
  emerald: '#059669',
  emeraldInk: '#047857',
  emeraldTint: '#ecfdf5',
  emeraldBorder: '#a7f3d0',
  amber: '#d97706',
  amberInk: '#b45309',
  amberTint: '#fffbeb',
  amberBorder: '#fde68a',
  teal: '#0f766e',
  tealTint: '#f0fdfa',
  tealBorder: '#99f6e4',
  crimson: '#dc2626',
  crimsonTint: '#fef2f2',
  crimsonBorder: '#fecaca',
} as const;

export const SlateDark = {
  canvas: '#0b1120',
  surface: '#0f172a',
  elevated: '#1e293b',
  inkPrimary: '#f8fafc',
  inkBody: '#e2e8f0',
  inkSecondary: '#94a3b8',
  border: 'rgba(248, 250, 252, 0.09)',
  accent: '#38bdf8',
  brandCta: '#1677ff',
  teal: '#2dd4bf',
} as const;

export const Colors = {
  light: {
    primary: Daylight.brandCta,
    primaryHover: Daylight.brandAccent,
    primaryLight: Daylight.brandTint,
    text: Daylight.inkPrimary,
    background: Daylight.canvas,
    card: Daylight.surface,
    border: Daylight.border,
    backgroundElement: Daylight.subtle,
    backgroundSelected: Daylight.brandTint,
    textSecondary: Daylight.inkSecondary,
    danger: Daylight.crimson,
    success: Daylight.emerald,
  },
  dark: {
    primary: SlateDark.accent,
    primaryHover: SlateDark.brandCta,
    primaryLight: '#112a45',
    text: SlateDark.inkPrimary,
    background: SlateDark.canvas,
    card: SlateDark.surface,
    border: '#334155',
    backgroundElement: SlateDark.elevated,
    backgroundSelected: '#334155',
    textSecondary: SlateDark.inkSecondary,
    danger: '#f87171',
    success: '#34d399',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: "'Plus Jakarta Sans', 'Noto Sans SC', -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif",
    serif: "Georgia, 'Noto Serif SC', serif",
    rounded: "'Plus Jakarta Sans', 'Noto Sans SC', sans-serif",
    mono: "'JetBrains Mono', SFMono-Regular, Consolas, monospace",
  },
});

export const MonoFont = Fonts?.mono ?? 'monospace';

export const EditorialShadow: Record<'card' | 'elevated' | 'fab' | 'sheet', ViewStyle> = {
  card: Platform.select<ViewStyle>({
    web: {
      boxShadow: '0 4px 20px rgba(15, 23, 42, 0.045)',
    } as ViewStyle,
    default: {
      shadowColor: '#0f172a',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.05,
      shadowRadius: 12,
      elevation: 2,
    },
  }) as ViewStyle,
  elevated: Platform.select<ViewStyle>({
    web: {
      boxShadow: '0 10px 30px rgba(15, 23, 42, 0.065)',
    } as ViewStyle,
    default: {
      shadowColor: '#0f172a',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.07,
      shadowRadius: 18,
      elevation: 4,
    },
  }) as ViewStyle,
  fab: Platform.select<ViewStyle>({
    web: {
      boxShadow: '0 8px 20px rgba(9, 88, 217, 0.24)',
    } as ViewStyle,
    default: {
      shadowColor: '#0958d9',
      shadowOffset: { width: 0, height: 5 },
      shadowOpacity: 0.22,
      shadowRadius: 12,
      elevation: 5,
    },
  }) as ViewStyle,
  sheet: Platform.select<ViewStyle>({
    web: {
      boxShadow: '0 -8px 28px rgba(15, 23, 42, 0.08)',
    } as ViewStyle,
    default: {
      shadowColor: '#0f172a',
      shadowOffset: { width: 0, height: -4 },
      shadowOpacity: 0.08,
      shadowRadius: 16,
      elevation: 8,
    },
  }) as ViewStyle,
};

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
