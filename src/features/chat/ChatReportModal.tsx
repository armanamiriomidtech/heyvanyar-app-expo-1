import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Socket } from 'socket.io-client';

import { AppText as Text } from '@/components/app-text';
import { formatNumber, strings } from '@/constants/strings';
import { Colors, Spacing } from '@/constants/theme';

const reportReasons = [
  ['misconduct', strings.tabs.chatReportMisconduct],
  ['illegal_goods', strings.tabs.chatReportIllegalGoods],
  ['advertising', strings.tabs.chatReportAdvertising],
  ['false_info', strings.tabs.chatReportFalseInfo],
  ['fraud', strings.tabs.chatReportFraud],
  ['pre_fraud', strings.tabs.chatReportPreFraud],
  ['suspected_fraud', strings.tabs.chatReportSuspectedFraud],
  ['other', strings.tabs.chatReportOther],
] as const;

type ReportReason = (typeof reportReasons)[number][0];

export function ChatReportModal({
  colors,
  onClose,
  pvId,
  socketRef,
  visible,
}: {
  colors: (typeof Colors)[keyof typeof Colors];
  onClose: () => void;
  pvId: string;
  socketRef: { current: Socket | null };
  visible: boolean;
}) {
  const [selectedReasons, setSelectedReasons] = useState<ReportReason[]>([]);
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);

  const toggleReason = (reason: ReportReason) => {
    setSelectedReasons((current) =>
      current.includes(reason)
        ? current.filter((item) => item !== reason)
        : [...current, reason],
    );
    setError('');
  };

  const submitReport = () => {
    if (isSubmitting || isSubmitted) return;
    const socket = socketRef.current;
    if (!socket?.connected) {
      setError(strings.tabs.chatReportConnectionError);
      return;
    }
    if (selectedReasons.length === 0) {
      setError(strings.tabs.chatReportSelectReason);
      return;
    }

    setError('');
    setIsSubmitting(true);
    const trimmedDescription = description.trim();
    socket.timeout(10_000).emit(
      'createChatReport',
      {
        pvId,
        reasons: selectedReasons,
        ...(trimmedDescription ? { description: trimmedDescription } : {}),
      },
      (timeoutError: Error | null, response: unknown) => {
        setIsSubmitting(false);
        if (timeoutError) {
          setError(strings.tabs.chatReportSubmitError);
          return;
        }
        if (typeof response !== 'object' || response === null) {
          setError(strings.tabs.chatReportSubmitError);
          return;
        }

        const result = response as { success?: unknown; message?: unknown };
        if (result.success === true) {
          setIsSubmitted(true);
        } else {
          setError(
            typeof result.message === 'string'
              ? result.message
              : strings.tabs.chatReportSubmitError,
          );
        }
      },
    );
  };

  return (
    <Modal
      animationType="fade"
      onRequestClose={() => {
        if (!isSubmitting) onClose();
      }}
      transparent
      visible={visible}>
      <View style={styles.overlay}>
        <Pressable
          accessibilityLabel={strings.tabs.chatReportClose}
          accessibilityRole="button"
          disabled={isSubmitting}
          onPress={onClose}
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay, opacity: 0.45 }]}
        />
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          pointerEvents="box-none"
          style={styles.keyboardAvoidingView}>
          <SafeAreaView
            edges={['bottom']}
            style={[styles.sheet, { backgroundColor: colors.background }]}>
            <ScrollView
              contentContainerStyle={styles.content}
              keyboardShouldPersistTaps="handled">
              <View style={styles.header}>
                <Text style={[styles.title, { color: colors.text }]}>
                  {strings.tabs.chatReportTitle}
                </Text>
                <Pressable
                  accessibilityLabel={strings.tabs.chatReportClose}
                  accessibilityRole="button"
                  disabled={isSubmitting}
                  onPress={onClose}
                  style={({ pressed }) => [
                    styles.closeButton,
                    pressed ? styles.pressed : null,
                  ]}>
                  <SymbolView
                    name={{ ios: 'xmark', android: 'close', web: 'close' }}
                    size={20}
                    tintColor={colors.textSecondary}
                  />
                </Pressable>
              </View>
              {isSubmitted ? (
                <Text style={[styles.success, { color: colors.primary }]}>
                  {strings.tabs.chatReportSuccess}
                </Text>
              ) : (
                <>
                  <Text style={[styles.description, { color: colors.textSecondary }]}>
                    {strings.tabs.chatReportPrompt}
                  </Text>
                  <View style={styles.reasons}>
                    {reportReasons.map(([reason, label]) => {
                      const selected = selectedReasons.includes(reason);
                      return (
                        <Pressable
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: selected }}
                          key={reason}
                          onPress={() => toggleReason(reason)}
                          style={({ pressed }) => [
                            styles.reason,
                            {
                              backgroundColor: selected
                                ? colors.backgroundElement
                                : colors.background,
                              borderColor: selected ? colors.primary : colors.border,
                            },
                            pressed ? styles.pressed : null,
                          ]}>
                          <SymbolView
                            name={{
                              ios: selected ? 'checkmark.square.fill' : 'square',
                              android: selected ? 'check_box' : 'check_box_outline_blank',
                              web: selected ? 'check_box' : 'check_box_outline_blank',
                            }}
                            size={20}
                            tintColor={selected ? colors.primary : colors.textSecondary}
                          />
                          <Text style={[styles.reasonLabel, { color: colors.text }]}>
                            {label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <TextInput
                    accessibilityLabel={strings.tabs.chatReportDescription}
                    maxLength={2000}
                    multiline
                    onChangeText={setDescription}
                    placeholder={strings.tabs.chatReportDescription}
                    placeholderTextColor={colors.textSubtle}
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.backgroundElement,
                        color: colors.text,
                        borderColor: colors.border,
                      },
                    ]}
                    textAlign="right"
                    textAlignVertical="top"
                    value={description}
                  />
                  <Text style={[styles.characterCount, { color: colors.textSubtle }]}>
                    {`${formatNumber(description.length)} / ${formatNumber(2000)}`}
                  </Text>
                </>
              )}
              {error ? (
                <Text accessibilityRole="alert" style={[styles.error, { color: colors.error }]}>
                  {error}
                </Text>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityState={{
                  disabled: isSubmitting || (!isSubmitted && selectedReasons.length === 0),
                }}
                disabled={isSubmitting || (!isSubmitted && selectedReasons.length === 0)}
                onPress={isSubmitted ? onClose : submitReport}
                style={({ pressed }) => [
                  styles.submitButton,
                  { backgroundColor: isSubmitted ? colors.backgroundElement : colors.primary },
                  pressed ? styles.pressed : null,
                ]}>
                <Text
                  style={[
                    styles.submitButtonText,
                    { color: isSubmitted ? colors.text : colors.onPrimary },
                  ]}>
                  {isSubmitted
                    ? strings.tabs.chatReportDone
                    : isSubmitting
                      ? strings.common.loading
                      : strings.tabs.chatReportSubmit}
                </Text>
              </Pressable>
            </ScrollView>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  keyboardAvoidingView: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
    padding: Spacing.three,
    width: '100%',
  },
  content: { gap: Spacing.two, paddingBottom: Spacing.two },
  header: {
    alignItems: 'center',
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  title: { fontSize: 16, fontWeight: '400', textAlign: 'right' },
  closeButton: { alignItems: 'center', height: 40, justifyContent: 'center', width: 40 },
  description: { fontSize: 13, lineHeight: 22, textAlign: 'right' },
  reasons: { gap: Spacing.one },
  reason: {
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    minHeight: 42,
    paddingHorizontal: Spacing.two,
  },
  reasonLabel: { flex: 1, fontSize: 14, textAlign: 'right' },
  input: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 14,
    minHeight: 88,
    padding: Spacing.two,
    writingDirection: 'rtl',
  },
  characterCount: { fontSize: 11, textAlign: 'left' },
  error: { fontSize: 12, lineHeight: 20, textAlign: 'right' },
  success: { fontSize: 14, lineHeight: 24, paddingVertical: Spacing.three, textAlign: 'center' },
  submitButton: {
    alignItems: 'center',
    borderRadius: 10,
    justifyContent: 'center',
    minHeight: 48,
  },
  submitButtonText: { fontSize: 15, fontWeight: '400' },
  pressed: { opacity: 0.75 },
});
