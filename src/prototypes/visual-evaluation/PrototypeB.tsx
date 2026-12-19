import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

/**
 * Prototype B placeholder: Reanimated + Skia evaluation target.
 * Neither react-native-reanimated nor @shopify/react-native-skia is installed
 * in package.json (Expo SDK 58 / RN 0.88.2). See NEMO_VISUAL_TECHNOLOGY_EVALUATION.md
 * for compatibility, Windows CMake/MAX_PATH impact, and recommendation.
 */
export function PrototypeB() {
  const { theme } = useTheme();
  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Text style={[styles.text, { color: theme.colors.textPrimary }]}>
        Prototype B (Reanimated + Skia) is not mounted because react-native-reanimated and @shopify/react-native-skia are not installed in this repository.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, justifyContent: 'center' },
  text: { fontSize: 14, lineHeight: 20 },
});
