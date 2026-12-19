import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { NemoCharacter } from '../../components/NemoCharacter';
import { useTheme } from '../../theme/ThemeContext';
import { DEMO_FINANCIAL_OVERVIEW } from './syntheticData';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/**
 * Prototype A: React Native Animated + react-native-svg + existing Nemo tokens.
 */
export function PrototypeA() {
  const { theme } = useTheme();
  const [selectedFlowId, setSelectedFlowId] = useState<string>('income');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('food');
  const [characterState, setCharacterState] = useState<'idle' | 'thinking' | 'happy'>('idle');
  const [reduceMotion, setReduceMotion] = useState(false);
  const goalAnim = useRef(new Animated.Value(0)).current;

  const goalRatio =
    DEMO_FINANCIAL_OVERVIEW.goal.currentMinor / DEMO_FINANCIAL_OVERVIEW.goal.targetMinor;

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (mounted) setReduceMotion(enabled);
    });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      goalAnim.setValue(goalRatio);
      return;
    }
    const anim = Animated.timing(goalAnim, {
      toValue: goalRatio,
      duration: 400,
      useNativeDriver: false,
    });
    anim.start();
    return () => anim.stop();
  }, [goalAnim, goalRatio, reduceMotion]);

  const selectedFlow =
    DEMO_FINANCIAL_OVERVIEW.flowSegments.find((s) => s.id === selectedFlowId) ??
    DEMO_FINANCIAL_OVERVIEW.flowSegments[0];

  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const animatedStrokeDashoffset = goalAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [circumference, 0],
  });

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.colors.background }]}
      contentContainerStyle={styles.content}
    >
      <Text style={[styles.badge, { color: theme.colors.textSecondary }]}>
        PROTOTYPE A (RN Animated + SVG) — DEMONSTRATION DATA ONLY
      </Text>

      <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
        <NemoCharacter state={characterState} presentation="compact" />
        <View style={styles.row}>
          {(['idle', 'thinking', 'happy'] as const).map((s) => (
            <Pressable
              key={s}
              onPress={() => setCharacterState(s)}
              style={[styles.chip, { borderColor: theme.colors.borderStrong }]}
              accessibilityRole="button"
              accessibilityLabel={`Set Nemo state ${s}`}
            >
              <Text style={{ color: theme.colors.textPrimary }}>{s}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
        <Text style={[styles.title, { color: theme.colors.textPrimary }]}>Money Flow</Text>
        <View style={styles.row}>
          {DEMO_FINANCIAL_OVERVIEW.flowSegments.map((seg) => (
            <Pressable
              key={seg.id}
              onPress={() => setSelectedFlowId(seg.id)}
              style={[
                styles.chip,
                {
                  borderColor: selectedFlowId === seg.id ? theme.colors.primary : theme.colors.border,
                  backgroundColor: selectedFlowId === seg.id ? theme.colors.primaryTint : 'transparent',
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Select ${seg.label}`}
            >
              <Text style={{ color: theme.colors.textPrimary }}>{seg.label}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={{ color: theme.colors.textSecondary, marginTop: 8 }}>
          {selectedFlow.label}: ₹{(selectedFlow.amountMinor / 100).toLocaleString('en-IN')} — {selectedFlow.sampleNote}
        </Text>
      </View>

      <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
        <Text style={[styles.title, { color: theme.colors.textPrimary }]}>Spending Breakdown</Text>
        {DEMO_FINANCIAL_OVERVIEW.categories.map((cat) => (
          <Pressable
            key={cat.id}
            onPress={() => setSelectedCategoryId(cat.id)}
            style={styles.catRow}
            accessibilityRole="button"
            accessibilityLabel={`Select category ${cat.label}`}
          >
            <Text style={{ color: selectedCategoryId === cat.id ? theme.colors.primary : theme.colors.textPrimary }}>
              {cat.label}
            </Text>
            <Text style={{ color: theme.colors.textSecondary, fontVariant: ['tabular-nums'] }}>
              ₹{(cat.amountMinor / 100).toLocaleString('en-IN')} / ₹{(cat.budgetMinor / 100).toLocaleString('en-IN')}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
        <Text style={[styles.title, { color: theme.colors.textPrimary }]}>{DEMO_FINANCIAL_OVERVIEW.goal.title}</Text>
        <View style={styles.row}>
          <Svg width={88} height={88} accessibilityLabel={`Goal progress ${Math.round(goalRatio * 100)}%`}>
            <Circle cx={44} cy={44} r={radius} stroke={theme.colors.border} strokeWidth={8} fill="none" />
            <AnimatedCircle
              cx={44}
              cy={44}
              r={radius}
              stroke={theme.colors.primary}
              strokeWidth={8}
              fill="none"
              strokeDasharray={`${circumference} ${circumference}`}
              strokeDashoffset={animatedStrokeDashoffset}
              strokeLinecap="round"
            />
          </Svg>
          <View style={{ flex: 1 }}>
            <Text style={{ color: theme.colors.textPrimary, fontVariant: ['tabular-nums'] }}>
              ₹{(DEMO_FINANCIAL_OVERVIEW.goal.currentMinor / 100).toLocaleString('en-IN')} / ₹{(DEMO_FINANCIAL_OVERVIEW.goal.targetMinor / 100).toLocaleString('en-IN')}
            </Text>
            <Text style={{ color: theme.colors.textSecondary }}>{DEMO_FINANCIAL_OVERVIEW.goal.estimatedCompletion}</Text>
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 12 },
  badge: { fontSize: 11, fontWeight: '600' },
  card: { borderWidth: 1, borderRadius: 18, padding: 14, gap: 8 },
  title: { fontSize: 16, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  chip: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8, minHeight: 44, justifyContent: 'center' },
  catRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, minHeight: 44, alignItems: 'center' },
});
