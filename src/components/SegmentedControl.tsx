import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { triggerCalmHaptic } from './DesignPrimitives';

export interface SegmentedOption<T extends string> {
  key: T;
  label: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  style,
}: {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (key: T) => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { theme, reducedMotion } = useTheme();
  const fadeAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (reducedMotion) {
      fadeAnim.setValue(1);
      return;
    }
    fadeAnim.setValue(0.84);
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: theme.motion.fast,
      useNativeDriver: true,
    }).start();
  }, [value, reducedMotion, fadeAnim, theme.motion.fast]);

  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.track,
        {
          backgroundColor: theme.colors.surfaceElevated,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.pill,
        },
        style,
      ]}
    >
      {options.map((opt) => {
        const selected = opt.key === value;
        return (
          <Pressable
            key={opt.key}
            onPress={() => {
              if (!selected) {
                triggerCalmHaptic('light');
                onChange(opt.key);
              }
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={opt.label}
            accessibilityHint={selected ? 'Selected' : `Select ${opt.label}`}
            style={styles.tabTouch}
          >
            <Animated.View
              style={[
                styles.pill,
                {
                  borderRadius: theme.radius.pill,
                  backgroundColor: selected ? theme.colors.surface : 'transparent',
                  borderColor: selected ? theme.colors.border : 'transparent',
                  opacity: selected ? fadeAnim : 1,
                },
                selected ? theme.shadows.card : null,
              ]}
            >
              <Text
                numberOfLines={1}
                style={[
                  theme.typography.caption,
                  {
                    fontSize: 13,
                    fontWeight: selected ? '700' : '500',
                    color: selected ? theme.colors.textPrimary : theme.colors.textSecondary,
                  },
                ]}
              >
                {opt.label}
              </Text>
            </Animated.View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    padding: 4,
    borderWidth: 1,
    gap: 4,
  },
  tabTouch: {
    flex: 1,
    minHeight: 44,
  },
  pill: {
    flex: 1,
    minHeight: 40,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
});
