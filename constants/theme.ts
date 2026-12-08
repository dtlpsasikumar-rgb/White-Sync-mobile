/**
 * White Sync design system.
 *
 * Midnight x Ember: charcoal header bands, terracotta actions, sand pages. Screens should read colors from
 * `Colors[theme]`, and use `Radius`, `Space`, `Shadow`, `Gradients` and `Type`
 * below instead of hardcoding hex values, radii or shadows, so the whole app
 * stays visually consistent.
 */

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#1F2421', // Charcoal ink
    textSecondary: '#7A6F62', // Warm grey
    background: '#FAF6EF', // Sand page
    surface: '#FFFFFF',
    surfaceSecondary: '#F4EFE7',
    surfaceVariant: '#E9DFCF', // Beige
    tint: '#E4572E',
    primary: '#E4572E', // Terracotta — buttons, links, active states
    primaryVariant: '#B4401F',
    primarySoft: '#FDE7DF', // Tinted backgrounds behind primary icons/chips
    secondary: '#7A6F62',
    icon: '#7A6F62',
    border: '#EDE5D8',
    tabIconDefault: '#A79C8E',
    tabIconSelected: '#E4572E',
    success: '#2F7D5B',
    danger: '#C8423B',
    warning: '#D99A14',
    info: '#3E7CB1',
    onPrimary: '#FFFFFF',
    cardShadow: 'rgba(31, 36, 33, 0.10)',
    placeholder: '#A79C8E',
    /** Charcoal header band, dark icon tiles and their raised steps. */
    ink: '#1F2421',
    /** Big dark cards (quotation total, calculator price). */
    inkDeep: '#1F2421',
    ink2: '#2A302C',
    ink3: '#3A413C',
    onInk: '#E9DFCF',
    onInkMuted: '#A79C8E',
    amber: '#F2B134',
    mint: '#7FD1A8', // Positive figures on the charcoal band
    plum: '#8E5BB5',
  },
  dark: {
    text: '#F4EFE7',
    textSecondary: '#B5AA9C',
    /**
     * Elevation ladder: each step is a visible increment so cards keep their
     * edges against the page.
     */
    background: '#121412',
    surface: '#1F2421',
    surfaceSecondary: '#2A302C',
    surfaceVariant: '#3A413C',
    tint: '#F08A68',
    primary: '#E4572E',
    primaryVariant: '#F08A68',
    primarySoft: 'rgba(228, 87, 46, 0.18)',
    secondary: '#B5AA9C',
    icon: '#B5AA9C',
    border: 'rgba(233, 223, 207, 0.12)',
    tabIconDefault: '#8C8173',
    tabIconSelected: '#F08A68',
    success: '#5FBF8F',
    danger: '#E8766F',
    warning: '#F2B134',
    info: '#6FA6D6',
    onPrimary: '#FFFFFF',
    cardShadow: 'rgba(0, 0, 0, 0.6)',
    placeholder: '#8C8173',
    // On the dark page, "ink" pieces (selected chips, avatars, icon tiles) sit one step
    // above the cards so they still read as dark tiles, not holes.
    ink: '#3A413C',
    inkDeep: '#0B0D0C',
    ink2: '#2A302C',
    ink3: '#4A524C',
    onInk: '#E9DFCF',
    onInkMuted: '#A79C8E',
    amber: '#F2B134',
    mint: '#7FD1A8',
    plum: '#B48AD6',
  },
};

/** Brand gradients: headers, hero cards, primary buttons. */
export const Gradients = {
  brand: ['#1F2421', '#2A302C', '#3A2A22'] as const, // Charcoal band with a warm edge
  brandSoft: ['#F07A55', '#E4572E'] as const, // Terracotta
  success: ['#3F8F6B', '#2F5D50'] as const,
  warning: ['#F2B134', '#D99A14'] as const,
  danger: ['#E4572E', '#C8423B'] as const,
  info: ['#5B95C6', '#3E7CB1'] as const,
};

/**
 * Status colours are dark enough to read on white; on dark cards they would be too
 * dim. toneFor() swaps each for a brighter partner in dark mode.
 */
const DARK_TONES: Record<string, string> = {
  '#2F7D5B': '#5FBF8F', // approved / dispatched / synced
  '#3E7CB1': '#6FA6D6', // pending / invoice generated
  '#D99A14': '#F2B134', // review / invoice pending
  '#8E5BB5': '#B48AD6', // re-open / delivery pending
  '#C8423B': '#E8766F', // cancelled
  '#8C8173': '#B5AA9C', // draft
  '#2F5D50': '#5FA58C', // SmartOps green
  '#E4572E': '#F07A55', // terracotta
};

export function toneFor(theme: 'light' | 'dark', hex: string): string {
  return theme === 'dark' ? DARK_TONES[(hex || '').toUpperCase()] ?? hex : hex;
}

/** Status colours shared by quotations, orders and visits. */
export const StatusColors = {
  approved: '#2F7D5B',
  pending: '#3E7CB1',
  review: '#D99A14',
  reopen: '#8E5BB5',
  cancelled: '#C8423B',
  draft: '#8C8173',
};

/** Corner radii. */
export const Radius = {
  sm: 10,
  md: 14,
  lg: 20,
  xl: 28,
  pill: 999,
};

/** Spacing scale. */
export const Space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
};

/**
 * Manrope, loaded once in app/_layout.tsx. Each weight is its own font file, so
 * screens pick a face with `fontFamily: manrope('w700')` instead of `fontWeight`
 * (fontWeight on a custom family can cause faux-bold on Android).
 */
export const FontFamily = {
  w200: 'Manrope_200ExtraLight',
  w300: 'Manrope_300Light',
  w400: 'Manrope_400Regular',
  w500: 'Manrope_500Medium',
  w600: 'Manrope_600SemiBold',
  w700: 'Manrope_700Bold',
  w800: 'Manrope_800ExtraBold',
} as const;

export type ManropeWeight = keyof typeof FontFamily;

export function manrope(weight: ManropeWeight): string {
  return FontFamily[weight];
}

/** Typography. */
export const Type = {
  title: { fontSize: 22, fontFamily: FontFamily.w800, letterSpacing: -0.3 },
  heading: { fontSize: 17, fontFamily: FontFamily.w800 },
  body: { fontSize: 14, fontFamily: FontFamily.w500 },
  label: { fontSize: 12, fontFamily: FontFamily.w700 },
  caption: { fontSize: 11, fontFamily: FontFamily.w600 },
  eyebrow: { fontSize: 11, fontFamily: FontFamily.w800, letterSpacing: 1.4 },
};

/** Elevation: pass `Shadow.card(theme)` into a style array. */
export const Shadow = {
  card: (theme: 'light' | 'dark') => ({
    shadowColor: theme === 'dark' ? '#000' : '#1F2421',
    shadowOpacity: theme === 'dark' ? 0.35 : 0.1,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  }),
  raised: (theme: 'light' | 'dark') => ({
    shadowColor: theme === 'dark' ? '#000' : '#1F2421',
    shadowOpacity: theme === 'dark' ? 0.5 : 0.22,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  }),
};

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    serif: "Georgia, 'Times New Roman', serif",
    rounded: "'SF Pro Rounded', 'Hiragino Maru Gothic ProN', Meiryo, 'MS PGothic', sans-serif",
    mono: "SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
  },
});
