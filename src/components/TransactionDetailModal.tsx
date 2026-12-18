import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  buildTransactionDetailModel,
} from '../services/finance/activityHelpers';
import { useTheme } from '../theme/ThemeContext';
import { BankAccount, CurrencyCode, SavingsGoal, Transaction } from '../types/domain';
import { CategoryIconBadge } from './CategoryIconBadge';
import {
  PrimaryButton,
  ProvenanceBadge,
  StateBanner,
  triggerCalmHaptic,
} from './DesignPrimitives';

interface TransactionDetailModalProps {
  visible: boolean;
  transaction: Transaction | null;
  accounts: BankAccount[];
  savingsGoals: SavingsGoal[];
  transactions: Transaction[];
  currency: CurrencyCode;
  locale: string;
  onClose: () => void;
  onEdit: (tx: Transaction) => void;
  onDelete: (txId: string) => Promise<void>;
}

export function TransactionDetailModal({
  visible,
  transaction,
  accounts,
  savingsGoals,
  transactions,
  currency,
  locale,
  onClose,
  onEdit,
  onDelete,
}: TransactionDetailModalProps) {
  const { theme, reducedMotion } = useTheme();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const slideAnim = useRef(new Animated.Value(reducedMotion ? 0 : 20)).current;
  const opacityAnim = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;

  useEffect(() => {
    if (visible) {
      setConfirmingDelete(false);
      setDeleting(false);
      setDeleteError(null);
      if (reducedMotion) {
        slideAnim.setValue(0);
        opacityAnim.setValue(1);
      } else {
        slideAnim.setValue(18);
        opacityAnim.setValue(0);
        Animated.parallel([
          Animated.timing(slideAnim, {
            toValue: 0,
            duration: theme.motion.normal,
            useNativeDriver: true,
          }),
          Animated.timing(opacityAnim, {
            toValue: 1,
            duration: theme.motion.normal,
            useNativeDriver: true,
          }),
        ]).start();
      }
    }
  }, [visible, transaction?.id, reducedMotion, slideAnim, opacityAnim, theme.motion.normal]);

  const model = useMemo(() => {
    if (!transaction) return null;
    return buildTransactionDetailModel(transaction, {
      accounts,
      savingsGoals,
      transactions,
      currency,
      locale,
    });
  }, [transaction, accounts, savingsGoals, transactions, currency, locale]);

  if (!transaction || !model) {
    return null;
  }

  const handleDeleteConfirm = async () => {
    setDeleteError(null);
    setDeleting(true);
    try {
      await onDelete(transaction.id);
      triggerCalmHaptic('success');
      onClose();
    } catch (err) {
      triggerCalmHaptic('warning');
      setDeleteError(
        err instanceof Error ? err.message : 'Could not delete this transaction.',
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reducedMotion ? 'none' : 'fade'}
      onRequestClose={() => {
        if (!deleting) onClose();
      }}
    >
      <View style={styles.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => {
            if (!deleting) onClose();
          }}
          accessibilityLabel="Close transaction details"
        />
        <Animated.View
          style={[
            styles.sheetCard,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.cardLarge,
              opacity: opacityAnim,
              transform: [{ translateY: slideAnim }],
            },
          ]}
        >
          <ScrollView contentContainerStyle={styles.sheetContent} showsVerticalScrollIndicator={false}>
            {/* Header */}
            <View style={styles.headerRow}>
              <CategoryIconBadge
                category={transaction.category}
                kind={transaction.kind}
                nature={transaction.transactionNature}
              />
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={theme.typography.h2} numberOfLines={2}>
                  {model.description}
                </Text>
                <View style={styles.badgeRow}>
                  <ProvenanceBadge provenance={model.provenance} />
                  {model.natureBadgeLabel ? (
                    <View
                      style={[
                        styles.naturePill,
                        {
                          backgroundColor: theme.colors.primaryTint,
                          borderColor: theme.colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          theme.typography.caption,
                          { color: theme.colors.primary, fontWeight: '600' },
                        ]}
                      >
                        {model.natureBadgeLabel}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>
              <Pressable
                onPress={() => {
                  if (!deleting) onClose();
                }}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Close"
                style={styles.closeBtn}
              >
                <Text style={[theme.typography.bodyMedium, { color: theme.colors.textSecondary }]}>
                  ✕
                </Text>
              </Pressable>
            </View>

            {/* Amount Hero */}
            <View
              style={[
                styles.amountBox,
                {
                  backgroundColor: theme.colors.background,
                  borderColor: theme.colors.border,
                  borderRadius: theme.radius.card,
                },
              ]}
            >
              <Text style={theme.typography.label}>AMOUNT</Text>
              <Text
                style={[
                  theme.typography.h1,
                  theme.typography.numeric,
                  {
                    color: model.isPositive
                      ? theme.colors.positiveText
                      : theme.colors.textPrimary,
                  },
                ]}
              >
                {model.amountFormatted}
              </Text>
            </View>

            {deleteError ? (
              <StateBanner kind="error" title="Could not delete" message={deleteError} />
            ) : null}

            {/* Detail Rows */}
            <View
              style={[
                styles.fieldsCard,
                {
                  borderColor: theme.colors.border,
                  borderRadius: theme.radius.card,
                  backgroundColor: theme.colors.surfaceElevated,
                },
              ]}
            >
              {model.fields.map((field, index) => (
                <View
                  key={field.label}
                  style={[
                    styles.fieldRow,
                    index < model.fields.length - 1
                      ? { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border }
                      : null,
                  ]}
                >
                  <Text style={[theme.typography.caption, { color: theme.colors.textSecondary }]}>
                    {field.label}
                  </Text>
                  <Text
                    style={[
                      theme.typography.bodyMedium,
                      { color: theme.colors.textPrimary, textAlign: 'right', flexShrink: 1 },
                    ]}
                  >
                    {field.value}
                  </Text>
                </View>
              ))}
            </View>

            {/* Actions */}
            {confirmingDelete ? (
              <View style={styles.confirmBox}>
                <StateBanner
                  kind="attention"
                  title="Delete this transaction?"
                  message="This updates your workspace totals and linked balances."
                />
                <View style={styles.actionRow}>
                  <PrimaryButton
                    title="Keep"
                    variant="ghost"
                    onPress={() => setConfirmingDelete(false)}
                    disabled={deleting}
                    style={{ flex: 1 }}
                  />
                  <PrimaryButton
                    title={deleting ? 'Deleting...' : 'Confirm Delete'}
                    variant="danger"
                    loading={deleting}
                    onPress={handleDeleteConfirm}
                    style={{ flex: 1.3 }}
                  />
                </View>
              </View>
            ) : (
              <View style={styles.actionRow}>
                <PrimaryButton
                  title="Delete"
                  variant="danger"
                  onPress={() => {
                    triggerCalmHaptic('light');
                    setConfirmingDelete(true);
                  }}
                  style={{ flex: 1 }}
                />
                <PrimaryButton
                  title="Edit"
                  variant="primary"
                  onPress={() => {
                    triggerCalmHaptic('light');
                    onClose();
                    onEdit(transaction);
                  }}
                  style={{ flex: 1.4 }}
                />
              </View>
            )}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(20, 35, 34, 0.45)',
    justifyContent: 'flex-end',
    padding: 12,
  },
  sheetCard: {
    borderWidth: 1,
    padding: 20,
    maxHeight: '88%',
    maxWidth: 540,
    width: '100%',
    alignSelf: 'center',
  },
  sheetContent: {
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  naturePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  closeBtn: {
    minWidth: 32,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  amountBox: {
    borderWidth: 1,
    padding: 14,
    gap: 4,
  },
  fieldsCard: {
    borderWidth: 1,
    paddingHorizontal: 14,
  },
  fieldRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 12,
  },
  confirmBox: {
    gap: 10,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
});
