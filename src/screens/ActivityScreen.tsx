import * as DocumentPicker from 'expo-document-picker';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { CategoryIconBadge } from '../components/CategoryIconBadge';
import {
  Card,
  PrimaryButton,
  ProvenanceBadge,
  StateBanner,
  triggerCalmHaptic,
} from '../components/DesignPrimitives';
import { NemoCharacter } from '../components/NemoCharacter';
import { TransactionDetailModal } from '../components/TransactionDetailModal';
import {
  resolveNemoStateForEvent,
} from '../services/character/nemoCharacterMotion';
import {
  ACTIVITY_FILTER_OPTIONS,
  ActivityFilterKey,
  getTransactionNatureLabel,
  groupTransactionsByDate,
  matchesActivityFilter,
} from '../services/finance/activityHelpers';
import { COUNTRIES, formatLocalDate, formatMoney } from '../services/globalisation/locale';
import { useNemoStore } from '../store/NemoStoreContext';
import { useTheme } from '../theme/ThemeContext';
import { Transaction, TransactionKind } from '../types/domain';
import { readPickedPdfBytes } from '../utils/fileBytes';

export function ActivityScreen() {
  const { theme, reducedMotion } = useTheme();
  const {
    workspace,
    globalNemoState,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    processStatementFile,
    updateStatementCandidate,
    confirmStatementImport,
    transactionDrafts,
    saveTransactionDraft,
    restoreTransactionDraft,
    submitTransactionDraft,
    discardTransactionDraft,
    pendingActivityFilter,
    clearPendingActivityFilter,
  } = useNemoStore();

  const [search, setSearch] = useState('');
  const [activityFilter, setActivityFilter] = useState<ActivityFilterKey>('all');

  useEffect(() => {
    if (pendingActivityFilter) {
      setActivityFilter(pendingActivityFilter);
      clearPendingActivityFilter();
    }
  }, [pendingActivityFilter, clearPendingActivityFilter]);
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [detailTx, setDetailTx] = useState<Transaction | null>(null);
  const [pipelinePct, setPipelinePct] = useState<number | null>(null);
  const [pipelineMsg, setPipelineMsg] = useState<string | null>(null);
  const [pipelineErr, setPipelineErr] = useState<string | null>(null);
  const [importSuccessMsg, setImportSuccessMsg] = useState<string | null>(null);

  const listAnim = useRef(new Animated.Value(1)).current;

  // Add / Edit Transaction Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [txKind, setTxKind] = useState<TransactionKind>('expense');
  const [txAmount, setTxAmount] = useState('');
  const [txDesc, setTxDesc] = useState('');
  const [txCategory, setTxCategory] = useState('');
  const [txDate, setTxDate] = useState(new Date().toISOString().slice(0, 10));
  const [txError, setTxError] = useState<string | null>(null);
  const [transactionDraftId, setTransactionDraftId] = useState<string | null>(null);

  const transactions = workspace?.transactions ?? [];
  const profile = workspace?.profile;
  const statementJobs = workspace?.statementJobs ?? [];

  const countryCfg = COUNTRIES[profile?.country ?? 'IN'];
  const allCategories = useMemo(
    () => [
      'All',
      ...new Set([
        ...countryCfg.expenseCategories,
        ...countryCfg.incomeCategories,
        ...transactions.map((t) => t.category),
      ]),
    ],
    [countryCfg, transactions],
  );

  const filteredTransactions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (!matchesActivityFilter(tx, activityFilter)) return false;
      if (categoryFilter !== 'All' && tx.category !== categoryFilter) return false;
      if (
        q &&
        !tx.description.toLowerCase().includes(q) &&
        !tx.category.toLowerCase().includes(q) &&
        !(tx.merchant ?? '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [transactions, activityFilter, categoryFilter, search]);

  const groupedTransactions = useMemo(
    () =>
      groupTransactionsByDate(filteredTransactions, {
        locale: profile?.locale ?? 'en-IN',
      }),
    [filteredTransactions, profile?.locale],
  );

  useEffect(() => {
    if (reducedMotion) {
      listAnim.setValue(1);
      return;
    }
    listAnim.setValue(0.85);
    Animated.timing(listAnim, {
      toValue: 1,
      duration: theme.motion.fast,
      useNativeDriver: true,
    }).start();
  }, [activityFilter, categoryFilter, reducedMotion, listAnim, theme.motion.fast]);

  if (!workspace || !profile) return null;

  const openNewTx = (kind: TransactionKind) => {
    setEditingTx(null);
    setTransactionDraftId(null);
    setTxKind(kind);
    setTxAmount('');
    setTxDesc('');
    setTxCategory(
      kind === 'income' ? countryCfg.incomeCategories[0] : countryCfg.expenseCategories[0],
    );
    setTxDate(new Date().toISOString().slice(0, 10));
    setTxError(null);
    setModalOpen(true);
  };

  const openEditTx = (tx: Transaction) => {
    setEditingTx(tx);
    setTransactionDraftId(null);
    setTxKind(tx.kind);
    setTxAmount(String(tx.amount));
    setTxDesc(tx.description);
    setTxCategory(tx.category);
    setTxDate(tx.occurredAt);
    setTxError(null);
    setModalOpen(true);
  };

  const handleSaveTx = async () => {
    const num = Number(txAmount);
    if (!Number.isFinite(num) || num <= 0) {
      setTxError('Amount must be greater than zero.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(txDate.trim())) {
      setTxError('Use YYYY-MM-DD format for date.');
      return;
    }
    try {
      if (editingTx) {
        await updateTransaction(editingTx.id, {
          kind: txKind,
          amount: num,
          description: txDesc.trim() || txCategory,
          category: txCategory,
          occurredAt: txDate.trim(),
        });
      } else {
        await addTransaction({
          kind: txKind,
          amount: num,
          description: txDesc.trim() || txCategory,
          category: txCategory,
          occurredAt: txDate.trim(),
        });
      }
      if (transactionDraftId) await submitTransactionDraft(transactionDraftId);
      triggerCalmHaptic('success');
      setModalOpen(false);
    } catch (err) {
      setTxError(err instanceof Error ? err.message : 'Unable to save transaction.');
    }
  };

  const handleSaveDraft = async () => {
    try {
      await saveTransactionDraft({
        draftId: transactionDraftId ?? undefined,
        kind: txKind,
        amountText: txAmount,
        category: txCategory,
        description: txDesc,
        occurredAt: txDate,
      });
      triggerCalmHaptic('success');
      setModalOpen(false);
    } catch (err) {
      setTxError(err instanceof Error ? err.message : 'Unable to save transaction draft.');
    }
  };

  const openTransactionDraft = async (draftId: string) => {
    const draft = transactionDrafts.find((item) => item.draftId === draftId);
    if (!draft) return;
    await restoreTransactionDraft(draftId);
    setTransactionDraftId(draftId);
    setEditingTx(null);
    setTxKind(draft.kind);
    setTxAmount(draft.amountText);
    setTxDesc(draft.description);
    setTxCategory(draft.category);
    setTxDate(draft.occurredAt);
    setTxError(null);
    setModalOpen(true);
  };

  const handleUploadPdf = async () => {
    setPipelineErr(null);
    setImportSuccessMsg(null);
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0];
      setPipelinePct(5);
      setPipelineMsg(`Reading ${asset.name}...`);
      const bytes = await readPickedPdfBytes(asset);
      const job = await processStatementFile(asset.name, bytes, (pct, msg) => {
        setPipelinePct(pct);
        setPipelineMsg(msg);
      });
      setPipelinePct(null);
      setPipelineMsg(null);
      if (job.stage === 'failed') {
        setPipelineErr(job.errorMessage ?? 'Unable to process PDF statement.');
      } else {
        triggerCalmHaptic('success');
      }
    } catch (err) {
      setPipelinePct(null);
      setPipelineMsg(null);
      setPipelineErr(err instanceof Error ? err.message : 'PDF upload failed.');
    }
  };

  const pendingJobs = statementJobs.filter((j) => j.stage === 'awaiting_review');

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.colors.background }]}
      contentContainerStyle={styles.content}
    >
      <View style={styles.topHeader}>
        <View style={{ flex: 1 }}>
          <Text style={theme.typography.h1}>Activity</Text>
          <Text style={theme.typography.caption}>
            Transactions, search, and bank statement PDF review
          </Text>
        </View>
        <NemoCharacter
          state={
            pipelinePct !== null
              ? resolveNemoStateForEvent('financial_data_saving')
              : pipelineErr
                ? resolveNemoStateForEvent('financial_warning_detected')
                : importSuccessMsg
                  ? resolveNemoStateForEvent('financial_action_succeeded')
                  : globalNemoState
          }
          presentation="compact"
        />
      </View>

      <View style={styles.actionRow}>
        <PrimaryButton
          title="+ Expense"
          onPress={() => openNewTx('expense')}
          style={{ flex: 1 }}
        />
        <PrimaryButton
          title="+ Income"
          variant="secondary"
          onPress={() => openNewTx('income')}
          style={{ flex: 1 }}
        />
        <PrimaryButton
          title="Import PDF"
          variant="ghost"
          onPress={handleUploadPdf}
          style={{ flex: 1 }}
        />
      </View>

      {transactionDrafts.some((draft) => draft.status !== 'submitted' && draft.status !== 'discarded') ? (
        <Card tone="amber" style={{ gap: 8 }}>
          <Text style={theme.typography.h3}>Unfinished transaction</Text>
          {transactionDrafts
            .filter((draft) => draft.status !== 'submitted' && draft.status !== 'discarded')
            .map((draft) => (
              <View key={draft.draftId} style={styles.draftRow}>
                <View style={{ flex: 1 }}>
                  <Text style={theme.typography.bodyMedium}>{draft.description || draft.category || 'Untitled draft'}</Text>
                  <Text style={theme.typography.caption}>{draft.kind === 'income' ? 'Income' : 'Expense'} · {draft.amountText || 'Amount not entered'} · Unfinished</Text>
                </View>
                <PrimaryButton title="Continue" variant="secondary" onPress={() => void openTransactionDraft(draft.draftId)} style={styles.draftButton} />
                <PrimaryButton title="Discard" variant="ghost" onPress={() => Alert.alert('Discard unfinished draft?', 'This removes the saved draft. No financial record will be changed.', [{ text: 'Keep draft', style: 'cancel' }, { text: 'Discard', style: 'destructive', onPress: () => void discardTransactionDraft(draft.draftId) }])} style={styles.draftButton} />
              </View>
            ))}
        </Card>
      ) : null}

      {pipelinePct !== null && pipelineMsg ? (
        <StateBanner
          kind="loading"
          title={`Processing PDF (${pipelinePct}%)`}
          message={pipelineMsg}
        />
      ) : null}

      {pipelineErr ? (
        <StateBanner kind="error" title="Statement processing issue" message={pipelineErr} />
      ) : null}

      {importSuccessMsg ? (
        <StateBanner kind="success" title="Imported into Activity" message={importSuccessMsg} />
      ) : null}

      {/* Statement Review Workbench */}
      {pendingJobs.map((job) => {
        const approvedCount = job.candidates.filter((c) => c.reviewStatus === 'approved').length;
        return (
          <Card key={job.id} tone="amber" style={{ gap: 10 }}>
            <View style={styles.topHeader}>
              <View style={{ flex: 1 }}>
                <Text style={theme.typography.h3}>Review Statement: {job.fileName}</Text>
                <Text style={theme.typography.caption}>
                  Uncertain or duplicate rows are never saved automatically. Approve each row to persist.
                </Text>
              </View>
              <ProvenanceBadge provenance="imported" />
            </View>

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <PrimaryButton
                title="Approve non-duplicates"
                variant="secondary"
                style={{ flex: 1, minHeight: 38 }}
                onPress={() => {
                  job.candidates.forEach((c) => {
                    if (!c.isPossibleDuplicate && c.confidence >= 0.7) {
                      updateStatementCandidate(job.id, c.id, { reviewStatus: 'approved' });
                    }
                  });
                }}
              />
            </View>

            {job.candidates.map((cand) => (
              <View
                key={cand.id}
                style={[
                  styles.candidateCard,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: cand.isPossibleDuplicate
                      ? theme.colors.negativeAccent
                      : theme.colors.border,
                  },
                ]}
              >
                <View style={styles.topHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={theme.typography.bodyMedium}>{cand.description}</Text>
                    <Text style={theme.typography.caption}>
                      {formatLocalDate(cand.occurredAt, profile.locale)} · {cand.category} ·{' '}
                      {Math.round(cand.confidence * 100)}% confidence
                    </Text>
                    {cand.isPossibleDuplicate ? (
                      <Text style={[theme.typography.caption, { color: theme.colors.negativeText }]}>
                        ⚠ {cand.duplicateReason}
                      </Text>
                    ) : null}
                  </View>
                  <Text
                    style={[
                      theme.typography.bodyMedium,
                      theme.typography.numeric,
                      {
                        color:
                          cand.kind === 'income'
                            ? theme.colors.positiveText
                            : theme.colors.textPrimary,
                      },
                    ]}
                  >
                    {formatMoney(
                      cand.kind === 'income' ? cand.amount : -cand.amount,
                      profile.currency,
                      profile.locale,
                      { showSign: true },
                    )}
                  </Text>
                </View>

                <View style={styles.candActions}>
                  <Pressable
                    onPress={() =>
                      updateStatementCandidate(job.id, cand.id, {
                        kind: cand.kind === 'expense' ? 'income' : 'expense',
                      })
                    }
                    style={[styles.smallBtn, { borderColor: theme.colors.border }]}
                  >
                    <Text style={theme.typography.caption}>
                      Type: {cand.kind === 'income' ? 'Income' : 'Expense'}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() =>
                      updateStatementCandidate(job.id, cand.id, {
                        reviewStatus:
                          cand.reviewStatus === 'approved' ? 'needs_review' : 'approved',
                      })
                    }
                    style={[
                      styles.smallBtn,
                      {
                        backgroundColor:
                          cand.reviewStatus === 'approved'
                            ? theme.colors.positiveBg
                            : theme.colors.background,
                        borderColor:
                          cand.reviewStatus === 'approved'
                            ? theme.colors.primary
                            : theme.colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        theme.typography.caption,
                        {
                          color:
                            cand.reviewStatus === 'approved'
                              ? theme.colors.positiveText
                              : theme.colors.textPrimary,
                          fontWeight: '600',
                        },
                      ]}
                    >
                      {cand.reviewStatus === 'approved' ? '✓ Approved' : 'Approve'}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() =>
                      updateStatementCandidate(job.id, cand.id, {
                        reviewStatus: 'rejected',
                      })
                    }
                    style={[styles.smallBtn, { borderColor: theme.colors.border }]}
                  >
                    <Text style={[theme.typography.caption, { color: theme.colors.negativeText }]}>
                      {cand.reviewStatus === 'rejected' ? 'Skipped' : 'Skip'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ))}

            <PrimaryButton
              title={`Confirm & Save ${approvedCount} Approved Transactions`}
              disabled={approvedCount === 0}
              onPress={async () => {
                const count = await confirmStatementImport(job.id);
                setImportSuccessMsg(`Saved ${count} confirmed transactions from ${job.fileName}.`);
                triggerCalmHaptic('success');
              }}
            />
          </Card>
        );
      })}

      {/* Search & Filters */}
      <Card style={{ gap: 10 }}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search description, merchant, or category..."
          placeholderTextColor={theme.colors.textMuted}
          style={[
            styles.searchInput,
            {
              color: theme.colors.textPrimary,
              backgroundColor: theme.colors.background,
              borderColor: theme.colors.borderStrong,
              borderRadius: theme.radius.input,
            },
          ]}
        />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {ACTIVITY_FILTER_OPTIONS.map((opt) => {
            const active = activityFilter === opt.value;
            return (
              <Pressable
                key={opt.value}
                onPress={() => {
                  triggerCalmHaptic('light');
                  setActivityFilter(opt.value);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[
                  styles.filterPill,
                  {
                    backgroundColor: active ? theme.colors.primaryTint : theme.colors.background,
                    borderColor: active ? theme.colors.primary : theme.colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    theme.typography.caption,
                    {
                      color: active ? theme.colors.primary : theme.colors.textSecondary,
                      fontWeight: active ? '700' : '500',
                    },
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {allCategories.map((cat) => {
            const active = categoryFilter === cat;
            return (
              <Pressable
                key={cat}
                onPress={() => setCategoryFilter(cat)}
                style={[
                  styles.filterPill,
                  {
                    backgroundColor: active ? theme.colors.primaryTint : theme.colors.background,
                    borderColor: active ? theme.colors.primary : theme.colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    theme.typography.caption,
                    { color: active ? theme.colors.primary : theme.colors.textSecondary },
                  ]}
                >
                  {cat}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </Card>

      {/* Transaction List */}
      {groupedTransactions.length === 0 ? (
        <StateBanner
          kind="empty"
          title="No matching transactions"
          message={
            transactions.length === 0
              ? 'Add an expense, record income, or import a bank statement PDF to get started.'
              : 'Try clearing your search or filters.'
          }
        />
      ) : (
        <Animated.View style={{ gap: 14, opacity: listAnim }}>
          {groupedTransactions.map((group) => (
            <View key={group.dateKey} style={styles.dateGroup}>
              <View style={styles.dateHeader}>
                <Text style={[theme.typography.label, { color: theme.colors.textSecondary }]}>
                  {group.title.toUpperCase()}
                </Text>
                <Text style={[theme.typography.caption, { color: theme.colors.textMuted }]}>
                  {group.transactions.length} {group.transactions.length === 1 ? 'item' : 'items'}
                </Text>
              </View>
              <View style={{ gap: 10 }}>
                {group.transactions.map((tx) => {
                  const natureLabel = getTransactionNatureLabel(tx.transactionNature);
                  return (
                    <Pressable
                      key={tx.id}
                      onPress={() => {
                        triggerCalmHaptic('light');
                        setDetailTx(tx);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`${tx.description}, ${formatMoney(
                        tx.kind === 'income' ? tx.amount : -tx.amount,
                        profile.currency,
                        profile.locale,
                        { showSign: true },
                      )}`}
                      style={({ pressed }) => ({
                        opacity: pressed ? 0.92 : 1,
                        transform: [{ scale: pressed && !reducedMotion ? theme.motion.pressScale : 1 }],
                      })}
                    >
                      <Card style={styles.txCard}>
                        <View style={styles.txRowMain}>
                          <CategoryIconBadge
                            category={tx.category}
                            kind={tx.kind}
                            nature={tx.transactionNature}
                          />
                          <View style={{ flex: 1, gap: 3 }}>
                            <Text style={theme.typography.bodyMedium} numberOfLines={1}>
                              {tx.description}
                            </Text>
                            <View style={styles.txMetaRow}>
                              <Text style={theme.typography.caption} numberOfLines={1}>
                                {tx.category} · {formatLocalDate(tx.occurredAt, profile.locale)}
                              </Text>
                              {natureLabel ? (
                                <View
                                  style={[
                                    styles.natureBadge,
                                    {
                                      backgroundColor: theme.colors.primaryTint,
                                      borderColor: theme.colors.border,
                                    },
                                  ]}
                                >
                                  <Text
                                    style={[
                                      theme.typography.caption,
                                      { color: theme.colors.primary, fontWeight: '600', fontSize: 11 },
                                    ]}
                                  >
                                    {natureLabel}
                                  </Text>
                                </View>
                              ) : null}
                            </View>
                          </View>
                          <View style={{ alignItems: 'flex-end', gap: 4 }}>
                            <Text
                              style={[
                                theme.typography.h3,
                                theme.typography.numeric,
                                {
                                  color:
                                    tx.kind === 'income'
                                      ? theme.colors.positiveText
                                      : theme.colors.textPrimary,
                                },
                              ]}
                            >
                              {formatMoney(
                                tx.kind === 'income' ? tx.amount : -tx.amount,
                                profile.currency,
                                profile.locale,
                                { showSign: true },
                              )}
                            </Text>
                            <ProvenanceBadge provenance={tx.provenance} />
                          </View>
                        </View>
                      </Card>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))}
        </Animated.View>
      )}

      {/* Transaction Detail Modal */}
      <TransactionDetailModal
        visible={detailTx !== null}
        transaction={detailTx}
        accounts={workspace.accounts}
        savingsGoals={workspace.savingsGoals}
        transactions={transactions}
        currency={profile.currency}
        locale={profile.locale}
        onClose={() => setDetailTx(null)}
        onEdit={(tx) => openEditTx(tx)}
        onDelete={async (txId) => {
          await deleteTransaction(txId);
        }}
      />

      {/* Add/Edit Transaction Modal */}
      <Modal visible={modalOpen} transparent animationType="fade" onRequestClose={() => setModalOpen(false)}>
        <View style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setModalOpen(false)} />
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radius.cardLarge,
              },
            ]}
          >
            <ScrollView contentContainerStyle={{ gap: 10 }}>
              <Text style={theme.typography.h2}>
                {editingTx ? 'Edit Transaction' : txKind === 'income' ? 'Add Income' : 'Add Expense'}
              </Text>
              {txError ? <StateBanner kind="error" title="Check input" message={txError} /> : null}

              <Text style={theme.typography.label}>AMOUNT ({profile.currency})</Text>
              <TextInput
                value={txAmount}
                onChangeText={setTxAmount}
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor={theme.colors.textMuted}
                style={[
                  styles.searchInput,
                  theme.typography.numeric,
                  {
                    color: theme.colors.textPrimary,
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.borderStrong,
                    borderRadius: theme.radius.input,
                  },
                ]}
              />

              <Text style={theme.typography.label}>DESCRIPTION</Text>
              <TextInput
                value={txDesc}
                onChangeText={setTxDesc}
                placeholder="Description"
                placeholderTextColor={theme.colors.textMuted}
                style={[
                  styles.searchInput,
                  {
                    color: theme.colors.textPrimary,
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.borderStrong,
                    borderRadius: theme.radius.input,
                  },
                ]}
              />

              <Text style={theme.typography.label}>DATE (YYYY-MM-DD)</Text>
              <TextInput
                value={txDate}
                onChangeText={setTxDate}
                placeholder="2026-12-16"
                placeholderTextColor={theme.colors.textMuted}
                style={[
                  styles.searchInput,
                  theme.typography.numeric,
                  {
                    color: theme.colors.textPrimary,
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.borderStrong,
                    borderRadius: theme.radius.input,
                  },
                ]}
              />

              <Text style={theme.typography.label}>CATEGORY</Text>
              <View style={styles.filterRow}>
                {(txKind === 'income' ? countryCfg.incomeCategories : countryCfg.expenseCategories).map(
                  (c) => {
                    const active = txCategory === c;
                    return (
                      <Pressable
                        key={c}
                        onPress={() => setTxCategory(c)}
                        style={[
                          styles.filterPill,
                          {
                            backgroundColor: active
                              ? theme.colors.primaryTint
                              : theme.colors.background,
                            borderColor: active ? theme.colors.primary : theme.colors.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            theme.typography.caption,
                            { color: active ? theme.colors.primary : theme.colors.textSecondary },
                          ]}
                        >
                          {c}
                        </Text>
                      </Pressable>
                    );
                  },
                )}
              </View>

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                <PrimaryButton
                  title="Cancel"
                  variant="ghost"
                  onPress={() => setModalOpen(false)}
                  style={{ flex: 1 }}
                />
                <PrimaryButton title="Save draft" variant="secondary" onPress={handleSaveDraft} style={{ flex: 1 }} />
                <PrimaryButton title="Save" onPress={handleSaveTx} style={{ flex: 1 }} />
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    padding: 16,
    paddingBottom: 100,
    maxWidth: 680,
    width: '100%',
    alignSelf: 'center',
    gap: 14,
  },
  topHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  draftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  draftButton: {
    minHeight: 38,
    paddingHorizontal: 10,
  },
  searchInput: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  candidateCard: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  candActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  smallBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  txCard: {
    gap: 8,
  },
  dateGroup: {
    gap: 8,
  },
  dateHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  txRowMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  txMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  natureBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  txActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 16,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(20, 35, 34, 0.45)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    borderWidth: 1,
    padding: 20,
    maxHeight: '85%',
    maxWidth: 520,
    width: '100%',
    alignSelf: 'center',
  },
});
