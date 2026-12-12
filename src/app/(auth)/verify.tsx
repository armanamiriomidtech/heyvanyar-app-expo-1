import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText as Text } from '@/components/app-text';
import { env } from '@/constants/env';
import { strings } from '@/constants/strings';
import { Colors, Spacing } from '@/constants/theme';
import { getAuthErrorMessage, HttpError } from '@/features/auth/api';
import { OtpInput } from '@/features/auth/components/OtpInput';
import { getLoginReturnParams, getPostLoginRoute } from '@/features/auth/returnRoute';
import { useResendTimer } from '@/features/auth/useResendTimer';
import { useSendOtp } from '@/features/auth/useSendOtp';
import { useVerifyOtp } from '@/features/auth/useVerifyOtp';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAuthStore } from '@/store/authStore';
import { SymbolView } from 'expo-symbols';

export default function VerifyScreen() {
  const {
    phone: rawPhone,
    debugCode: rawDebugCode,
    returnTo: rawReturnTo,
    adShortLink: rawAdShortLink,
    pvId: rawPvId,
  } = useLocalSearchParams<{
    phone?: string;
    debugCode?: string;
    returnTo?: string;
    adShortLink?: string;
    pvId?: string;
  }>();
  const phone = typeof rawPhone === 'string' ? rawPhone : '';
  const initialDebugCode =
    env.showTestOtp && typeof rawDebugCode === 'string' && /^\d{5}$/.test(rawDebugCode)
      ? rawDebugCode
      : null;
  const returnParams = getLoginReturnParams({
    returnTo: rawReturnTo,
    adShortLink: rawAdShortLink,
    pvId: rawPvId,
  });
  const [code, setCode] = useState('');
  const [debugCode, setDebugCode] = useState(initialDebugCode);
  const [errorMessage, setErrorMessage] = useState('');
  const submitLock = useRef(false);
  const resendLock = useRef(false);
  const verifyOtpMutation = useVerifyOtp();
  const sendOtpMutation = useSendOtp();
  const { remainingSeconds, start } = useResendTimer(60);
  const login = useAuthStore((state) => state.login);
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];

  const handleVerify = useCallback(
    async (value: string) => {
      if (submitLock.current || verifyOtpMutation.isPending || value.length !== 5) return;
      submitLock.current = true;
      setErrorMessage('');
      try {
        const result = await verifyOtpMutation.mutateAsync({ phone, code: value });
        await login(result.accessToken, getPostLoginRoute(returnParams ?? {}));
      } catch (error) {
        if (error instanceof HttpError && (error.status === 400 || error.status === 401)) {
          setCode('');
          setErrorMessage(getAuthErrorMessage(error, strings.auth.invalidOtp));
        } else {
          setErrorMessage(getAuthErrorMessage(error));
        }
      } finally {
        submitLock.current = false;
      }
    },
    [login, phone, returnParams, verifyOtpMutation],
  );

  const handleResend = async () => {
    if (resendLock.current || remainingSeconds > 0 || sendOtpMutation.isPending) return;
    resendLock.current = true;
    setErrorMessage('');
    try {
      const nextDebugCode = await sendOtpMutation.mutateAsync(phone);
      setDebugCode(nextDebugCode);
      setCode('');
      start(60);
    } catch (error) {
      if (error instanceof HttpError && error.status === 429) {
        start(error.retryAfter ?? 60);
      }
      setErrorMessage(getAuthErrorMessage(error));
    } finally {
      resendLock.current = false;
    }
  };

  if (!/^09\d{9}$/.test(phone)) return <Redirect href="/(auth)/login" />;

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>

      {/* <View style={styles.header}>
        <Pressable
          accessibilityLabel={strings.common.backToHome}
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => router.replace('/(auth)/login')}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}>
          <SymbolView
            name={{ ios: 'arrow.left', android: 'arrow_back', web: 'arrow_back' }}
            size={24}
            tintColor={colors.text}
          />
        </Pressable>
      </View> */}
      <View style={styles.header}>
        <Pressable
          accessibilityLabel={strings.common.backToHome}
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => router.replace('/(tabs)')}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}>
          <SymbolView
            name={{ ios: 'arrow.right', android: 'arrow_forward', web: 'arrow_forward' }}
            size={22}
            tintColor={colors.text}
          />
        </Pressable>
        <Text numberOfLines={1} style={[styles.headerTitle, { color: colors.text }]}>
          {strings.auth.verifyTitle}
        </Text>
      </View>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.flex}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled">
          <View style={styles.form}>
            <Text style={[styles.title, { color: colors.text }]}>{strings.auth.verifyTitle}</Text>
            <Text style={[styles.description, { color: colors.textSecondary }]}>
              {strings.auth.verifyDescription}
            </Text>
            <Text style={[styles.phone, { color: colors.text }]}>{phone}</Text>

            {debugCode ? (
              <Pressable
                accessibilityLabel={`${strings.auth.testCode}: ${debugCode}`}
                accessibilityRole="button"
                onPress={() => {
                  setCode(debugCode);
                  void handleVerify(debugCode);
                }}
                style={({ pressed }) => [styles.debugCode, pressed && styles.pressed]}>
                <Text style={[styles.debugCodeLabel, { color: colors.textSecondary }]}>
                  {strings.auth.testCode}
                </Text>
                <Text style={[styles.debugCodeValue, { color: colors.primary }]}>{debugCode}</Text>
              </Pressable>
            ) : null}

            <OtpInput
              accessibilityLabel={strings.auth.codeLabel}
              editable={!verifyOtpMutation.isPending}
              onChange={(value) => {
                setCode(value);
                setErrorMessage('');
              }}
              onComplete={(value) => void handleVerify(value)}
              value={code}
            />

            {errorMessage ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {errorMessage}
              </Text>
            ) : null}

          </View>
        </ScrollView>
        <View style={styles.footer}>
          <Pressable
            accessibilityLabel={strings.auth.verifyCode}
            accessibilityRole="button"
            accessibilityState={{ disabled: verifyOtpMutation.isPending || code.length !== 5 }}
            disabled={verifyOtpMutation.isPending || code.length !== 5}
            onPress={() => void handleVerify(code)}
            style={({ pressed }) => [
              styles.button,
              { backgroundColor: colors.primary },
              pressed && !verifyOtpMutation.isPending ? styles.pressed : null,
              verifyOtpMutation.isPending || code.length !== 5 ? styles.disabled : null,
            ]}>
            {verifyOtpMutation.isPending ? (
              <ActivityIndicator
                accessibilityLabel={strings.common.loading}
                color={colors.onPrimary}
              />
            ) : (
              <Text style={[styles.buttonText, { color: colors.onPrimary }]}>
                {strings.auth.verifyCode}
              </Text>
            )}
          </Pressable>
          <Pressable
            accessibilityLabel={strings.auth.editPhone}
            accessibilityRole="button"
            onPress={() =>
              router.replace({
                pathname: '/(auth)/login',
                ...(returnParams ? { params: returnParams } : {}),
              })
            }
            style={({ pressed }) => pressed && styles.pressed}>
            <Text style={[styles.editPhone, { color: colors.textSecondary }]}>
              {strings.auth.editPhone}
            </Text>
          </Pressable>
          <Pressable
            accessibilityLabel={
              remainingSeconds > 0 ? strings.auth.resendIn(remainingSeconds) : strings.auth.resendCode
            }
            accessibilityRole="button"
            accessibilityState={{
              disabled: remainingSeconds > 0 || sendOtpMutation.isPending,
            }}
            disabled={remainingSeconds > 0 || sendOtpMutation.isPending}
            onPress={() => void handleResend()}
            style={({ pressed }) => pressed && styles.pressed}>
            {sendOtpMutation.isPending ? (
              <View style={styles.resendRow}>
                <ActivityIndicator size="small" color={colors.textSecondary} />
                <Text style={[styles.resendText, { color: colors.textSecondary }]}>
                  {strings.auth.resendingCode}
                </Text>
              </View>
            ) : (
              <Text
                style={[
                  styles.resendText,
                  { color: colors.textSecondary },
                  remainingSeconds > 0 ? styles.disabledText : null,
                ]}>
                {remainingSeconds > 0
                  ? strings.auth.resendIn(remainingSeconds)
                  : strings.auth.resendCode}
              </Text>
            )}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    flexDirection: 'row-reverse',
    minHeight: 56,
    paddingHorizontal: Spacing.three,
  },

  backButton: {
    alignItems: 'center',
    justifyContent: 'center',
    height: 44,
    width: 40,
    flexShrink: 0,
  },

  headerTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '500',
    textAlign: 'right',
    flexShrink: 1,
  },
  flex: { flex: 1 },
  safeArea: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: Spacing.four,
  },
  footer: {
    alignItems: 'stretch',
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.two,
    paddingTop: Spacing.two,
  },
  form: { gap: Spacing.three, width: '100%', alignSelf: 'center', maxWidth: 480 },
  title: { fontSize: 16, fontWeight: '500', textAlign: 'right' },
  description: { fontSize: 12, lineHeight: 26, textAlign: 'right' },
  phone: { fontSize: 14, fontWeight: '500', textAlign: 'right', writingDirection: 'ltr' },
  debugCode: {
    alignItems: 'center',
    borderColor: Colors.light.primary,
    borderRadius: 12,
    borderWidth: 1,
    gap: Spacing.one,
    padding: Spacing.three,
  },
  debugCodeLabel: { fontSize: 12, textAlign: 'center' },
  debugCodeValue: { fontSize: 24, fontWeight: '700', letterSpacing: 6 },
  editPhone: { fontSize: 12, textAlign: 'right', color: Colors.light.primary },
  button: {
    alignItems: 'center',
    borderRadius: 12,
    justifyContent: 'center',
    minHeight: 54,
    paddingHorizontal: Spacing.three,

  },
  buttonText: { fontSize: 12, fontWeight: '500' },
  resendText: { fontSize: 12, textAlign: 'right' },
  resendRow: { alignItems: 'center', flexDirection: 'row', gap: Spacing.two, justifyContent: 'center' },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.6 },
  disabledText: { opacity: 0.65 },
  error: { color: Colors.light.error, textAlign: 'right', lineHeight: 22 },
});
