import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { AppText as Text } from '@/components/app-text';
import { strings } from '@/constants/strings';
import { Colors, FontFamilies, Spacing } from '@/constants/theme';
import { getAuthErrorMessage } from '@/features/auth/api';
import { getCurrentUser, updateCurrentUser } from '@/features/profile/api';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAuthStore } from '@/store/authStore';

export default function MyProfileScreen() {
  const status = useAuthStore((state) => state.status);
  const queryClient = useQueryClient();
  const profileQuery = useQuery({
    queryKey: ['profile', 'me'],
    queryFn: getCurrentUser,
    enabled: status === 'authenticated',
    retry: false,
  });
  const [name, setName] = useState<string | null>(null);
  const [family, setFamily] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];

  useEffect(() => {
    if (status === 'unauthenticated') router.replace('/(auth)/login');
  }, [status]);

  const nameValue = name ?? profileQuery.data?.name ?? '';
  const familyValue = family ?? profileQuery.data?.family ?? '';

  const handleSave = async () => {
    const nextName = nameValue.trim();
    const nextFamily = familyValue.trim();
    if (!nextName) {
      setErrorMessage(strings.tabs.profileNameRequired);
      return;
    }
    if (!nextFamily) {
      setErrorMessage(strings.tabs.profileFamilyRequired);
      return;
    }
    if (isSaving) return;

    setIsSaving(true);
    setErrorMessage('');
    try {
      const updatedProfile = await updateCurrentUser({ name: nextName, family: nextFamily });
      queryClient.setQueryData(['profile', 'me'], updatedProfile);
      router.back();
    } catch (error) {
      setErrorMessage(getAuthErrorMessage(error, strings.tabs.profileSaveError));
    } finally {
      setIsSaving(false);
    }
  };

  if (status !== 'authenticated') return null;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardAvoidingView}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <Pressable
              accessibilityLabel={strings.common.back}
              accessibilityRole="button"
              onPress={() => router.back()}
              style={({ pressed }) => [styles.backButton, pressed ? styles.pressed : null]}>
              <SymbolView
                name={{ ios: 'chevron.right', android: 'arrow_forward', web: 'arrow_forward' }}
                size={22}
                tintColor={colors.icon}
              />
            </Pressable>
            <Text style={[styles.title, { color: colors.text }]}>
              {strings.tabs.myProfileTitle}
            </Text>
          </View>

          {profileQuery.isPending ? (
            <View style={styles.loading}>
              <ActivityIndicator color={colors.textSecondary} />
            </View>
          ) : profileQuery.isError ? (
            <View style={styles.loading}>
              <Text style={[styles.error, { color: colors.textSecondary }]}>
                {strings.tabs.profileLoadingError}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => void profileQuery.refetch()}
                style={({ pressed }) => pressed ? styles.pressed : null}>
                <Text style={{ color: colors.primary }}>{strings.common.retry}</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.text }]}>
                  {strings.tabs.profileName}
                </Text>
                <TextInput
                  autoCapitalize="words"
                  editable={!isSaving}
                  onChangeText={(value) => {
                    setName(value);
                    setErrorMessage('');
                  }}
                  placeholder={strings.tabs.profileName}
                  placeholderTextColor={colors.textSecondary}
                  returnKeyType="next"
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.backgroundElement,
                      borderColor: colors.border,
                      color: colors.text,
                    },
                  ]}
                  value={nameValue}
                />
              </View>
              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.text }]}>
                  {strings.tabs.profileFamily}
                </Text>
                <TextInput
                  autoCapitalize="words"
                  editable={!isSaving}
                  onChangeText={(value) => {
                    setFamily(value);
                    setErrorMessage('');
                  }}
                  onSubmitEditing={() => void handleSave()}
                  placeholder={strings.tabs.profileFamily}
                  placeholderTextColor={colors.textSecondary}
                  returnKeyType="done"
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.backgroundElement,
                      borderColor: colors.border,
                      color: colors.text,
                    },
                  ]}
                  value={familyValue}
                />
              </View>
              {errorMessage ? (
                <Text accessibilityRole="alert" style={[styles.error, { color: colors.error }]}>
                  {errorMessage}
                </Text>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: isSaving }}
                disabled={isSaving}
                onPress={() => void handleSave()}
                style={({ pressed }) => [
                  styles.saveButton,
                  { backgroundColor: colors.primary },
                  pressed && !isSaving ? styles.pressed : null,
                  isSaving ? styles.disabled : null,
                ]}>
                {isSaving ? (
                  <ActivityIndicator color={colors.onPrimary} />
                ) : (
                  <Text style={[styles.saveButtonText, { color: colors.onPrimary }]}>
                    {strings.tabs.profileSave}
                  </Text>
                )}
              </Pressable>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  keyboardAvoidingView: { flex: 1 },
  content: { flexGrow: 1, gap: Spacing.four, padding: Spacing.four },
  header: {
    alignItems: 'center',
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    minHeight: 48,
  },
  backButton: { alignItems: 'center', height: 44, justifyContent: 'center', width: 44 },
  title: { fontSize: 16, fontWeight: '500', textAlign: 'right' },
  field: { gap: Spacing.two },
  label: { fontSize: 14, fontWeight: '500', textAlign: 'right' },
  input: {
    borderRadius: 10,
    borderWidth: 1,
    fontFamily: FontFamilies.regular,
    fontSize: 15,
    minHeight: 52,
    paddingHorizontal: Spacing.three,
    textAlign: 'right',
  },
  loading: { alignItems: 'center', flex: 1, gap: Spacing.two, justifyContent: 'center' },
  error: { lineHeight: 22, textAlign: 'right' },
  saveButton: {
    alignItems: 'center',
    borderRadius: 12,
    justifyContent: 'center',
    marginTop: 'auto',
    minHeight: 56,
  },
  saveButtonText: { fontSize: 16, fontWeight: '500' },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.6 },
});
