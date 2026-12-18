import { TextStyle, ViewStyle } from 'react-native';

export const PALETTE = {
  deepForest: '#142322',
  softIvory: '#F7F8F4',
  nemoTeal: '#268C80',
  softMint: '#DDF1E9',
  warmAmber: '#F1C66D',
  softCoral: '#EF8C79',
  // Restrained neutrals derived from Deep Forest and Soft Ivory
  white: '#FFFFFF',
  forestMuted: '#4A5B59',
  forestSubtle: '#728482',
  ivorySurface: '#FFFFFF',
  ivoryElevated: '#F0F2EC',
  borderLight: '#E1E6DF',
  borderStrong: '#C9D2CA',
  tealDark: '#1D6E64',
  tealTint: '#E9F5F2',
  amberBg: '#FDF6E4',
  amberText: '#7D5808',
  coralBg: '#FDF0ED',
  coralText: '#9B3A29',
  mintText: '#14584E',
  // Dark mode equivalents (same semantic contract)
  darkBg: '#0E1918',
  darkSurface: '#152524',
  darkElevated: '#1C302E',
  darkText: '#F2F5F1',
  darkTextMuted: '#A7B8B5',
  darkTextSubtle: '#7F9490',
  darkBorder: '#273E3C',
  darkTeal: '#39AD9F',
  darkMintBg: '#183833',
  darkAmberBg: '#332A16',
  darkCoralBg: '#361E1A',
} as const;

export const MOTION_TOKENS = {
  fast: 150,
  normal: 240,
  slow: 360,
  pressScale: 0.97,
} as const;

export const INTERACTION_TOKENS = {
  minTarget: 44,
  comfortableTarget: 48,
  actionGap: 10,
  formSheetPadding: 20,
  formSheetMaxHeight: '90%',
} as const;

export interface ThemeTokens {
  mode: 'light' | 'dark';
  colors: {
    background: string;
    surface: string;
    surfaceElevated: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
    primary: string;
    primaryPressed: string;
    primaryText: string;
    primaryTint: string;
    positiveBg: string;
    positiveText: string;
    attentionBg: string;
    attentionAccent: string;
    attentionText: string;
    negativeBg: string;
    negativeAccent: string;
    negativeText: string;
    border: string;
    borderStrong: string;
    tabBarBg: string;
    shadowColor: string;
    trackBg: string;
    heroBorder: string;
    iconBadgeNeutral: string;
    iconBadgeTeal: string;
    iconBadgeMint: string;
    iconBadgeAmber: string;
    iconBadgeCoral: string;
  };
  motion: typeof MOTION_TOKENS;
  interaction: typeof INTERACTION_TOKENS;
  radius: {
    card: number;
    cardLarge: number;
    button: number;
    pill: number;
    input: number;
  };
  spacing: (units: number) => number;
  typography: {
    heroNum: TextStyle;
    h1: TextStyle;
    h2: TextStyle;
    h3: TextStyle;
    body: TextStyle;
    bodyMedium: TextStyle;
    caption: TextStyle;
    label: TextStyle;
    numeric: TextStyle;
  };
  shadows: {
    card: ViewStyle;
    floating: ViewStyle;
  };
}

export const spacing = (units: number): number => units * 4;

export const FONT_FAMILY = {
  heading: 'PlusJakartaSans_700Bold',
  headingSemi: 'PlusJakartaSans_600SemiBold',
  body: 'PlusJakartaSans_400Regular',
  bodyMedium: 'PlusJakartaSans_500Medium',
  data: 'Inter_500Medium',
  dataBold: 'Inter_700Bold',
} as const;

function buildTypography(textPrimary: string, textSecondary: string): ThemeTokens['typography'] {
  return {
    heroNum: {
      fontFamily: FONT_FAMILY.dataBold,
      fontSize: 32,
      lineHeight: 38,
      letterSpacing: -0.6,
      color: textPrimary,
      fontVariant: ['tabular-nums'],
    },
    h1: {
      fontFamily: FONT_FAMILY.heading,
      fontSize: 26,
      lineHeight: 32,
      letterSpacing: -0.4,
      color: textPrimary,
    },
    h2: {
      fontFamily: FONT_FAMILY.headingSemi,
      fontSize: 20,
      lineHeight: 26,
      letterSpacing: -0.2,
      color: textPrimary,
    },
    h3: {
      fontFamily: FONT_FAMILY.headingSemi,
      fontSize: 16,
      lineHeight: 22,
      color: textPrimary,
    },
    body: {
      fontFamily: FONT_FAMILY.body,
      fontSize: 15,
      lineHeight: 22,
      color: textPrimary,
    },
    bodyMedium: {
      fontFamily: FONT_FAMILY.bodyMedium,
      fontSize: 15,
      lineHeight: 22,
      color: textPrimary,
    },
    caption: {
      fontFamily: FONT_FAMILY.body,
      fontSize: 12,
      lineHeight: 17,
      color: textSecondary,
    },
    label: {
      fontFamily: FONT_FAMILY.headingSemi,
      fontSize: 12,
      lineHeight: 16,
      letterSpacing: 0.4,
      color: textSecondary,
    },
    numeric: {
      fontFamily: FONT_FAMILY.data,
      fontVariant: ['tabular-nums'],
      color: textPrimary,
    },
  };
}

export const lightTheme: ThemeTokens = {
  mode: 'light',
  colors: {
    background: PALETTE.softIvory,
    surface: PALETTE.ivorySurface,
    surfaceElevated: PALETTE.ivoryElevated,
    textPrimary: PALETTE.deepForest,
    textSecondary: PALETTE.forestMuted,
    textMuted: PALETTE.forestSubtle,
    primary: PALETTE.nemoTeal,
    primaryPressed: PALETTE.tealDark,
    primaryText: PALETTE.white,
    primaryTint: PALETTE.tealTint,
    positiveBg: PALETTE.softMint,
    positiveText: PALETTE.mintText,
    attentionBg: PALETTE.amberBg,
    attentionAccent: PALETTE.warmAmber,
    attentionText: PALETTE.amberText,
    negativeBg: PALETTE.coralBg,
    negativeAccent: PALETTE.softCoral,
    negativeText: PALETTE.coralText,
    border: PALETTE.borderLight,
    borderStrong: PALETTE.borderStrong,
    tabBarBg: PALETTE.white,
    shadowColor: PALETTE.deepForest,
    trackBg: '#E8ECE6',
    heroBorder: '#CBE3DD',
    iconBadgeNeutral: PALETTE.ivoryElevated,
    iconBadgeTeal: PALETTE.tealTint,
    iconBadgeMint: PALETTE.softMint,
    iconBadgeAmber: PALETTE.amberBg,
    iconBadgeCoral: PALETTE.coralBg,
  },
  motion: MOTION_TOKENS,
  interaction: INTERACTION_TOKENS,
  radius: {
    card: 18,
    cardLarge: 20,
    button: 14,
    pill: 999,
    input: 14,
  },
  spacing,
  typography: buildTypography(PALETTE.deepForest, PALETTE.forestMuted),
  shadows: {
    card: {
      shadowColor: PALETTE.deepForest,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.04,
      shadowRadius: 8,
      elevation: 1,
    },
    floating: {
      shadowColor: PALETTE.deepForest,
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.1,
      shadowRadius: 14,
      elevation: 4,
    },
  },
};

export const darkTheme: ThemeTokens = {
  mode: 'dark',
  colors: {
    background: PALETTE.darkBg,
    surface: PALETTE.darkSurface,
    surfaceElevated: PALETTE.darkElevated,
    textPrimary: PALETTE.darkText,
    textSecondary: PALETTE.darkTextMuted,
    textMuted: PALETTE.darkTextSubtle,
    primary: PALETTE.darkTeal,
    primaryPressed: PALETTE.nemoTeal,
    primaryText: PALETTE.deepForest,
    primaryTint: PALETTE.darkMintBg,
    positiveBg: PALETTE.darkMintBg,
    positiveText: PALETTE.softMint,
    attentionBg: PALETTE.darkAmberBg,
    attentionAccent: PALETTE.warmAmber,
    attentionText: PALETTE.warmAmber,
    negativeBg: PALETTE.darkCoralBg,
    negativeAccent: PALETTE.softCoral,
    negativeText: PALETTE.softCoral,
    border: PALETTE.darkBorder,
    borderStrong: '#385754',
    tabBarBg: PALETTE.darkSurface,
    shadowColor: '#000000',
    trackBg: '#243836',
    heroBorder: '#2B524D',
    iconBadgeNeutral: PALETTE.darkElevated,
    iconBadgeTeal: PALETTE.darkMintBg,
    iconBadgeMint: PALETTE.darkMintBg,
    iconBadgeAmber: PALETTE.darkAmberBg,
    iconBadgeCoral: PALETTE.darkCoralBg,
  },
  motion: MOTION_TOKENS,
  interaction: INTERACTION_TOKENS,
  radius: lightTheme.radius,
  spacing,
  typography: buildTypography(PALETTE.darkText, PALETTE.darkTextMuted),
  shadows: {
    card: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.18,
      shadowRadius: 8,
      elevation: 1,
    },
    floating: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.3,
      shadowRadius: 16,
      elevation: 4,
    },
  },
};
