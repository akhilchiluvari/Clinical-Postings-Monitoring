import { FirstLoginRequestSchema, PASSWORD_MIN_LENGTH, type DeviceInfo } from '@cpm/shared';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text } from 'react-native';

import { api } from '@/api';
import { useAuth } from '@/auth/context';
import { getDeviceInfo } from '@/auth/device';
import { Button, Card, Field, Notice, Row, errorMessage, styles } from '@/ui/kit';

const BIND_REJECTION_TEXT = {
  'invalid-credentials': 'Roll number or temporary password is incorrect. Go back and sign in again.',
  'already-activated': 'This account is already set up. Sign in with your own password.',
  'account-disabled': 'This account is disabled. Contact the Placement Officer.',
  'device-revoked': 'This phone was removed from your account. Contact the Placement Officer.',
} as const;

export default function FirstLoginScreen() {
  const { pendingFirstLogin, completeFirstLogin, cancelFirstLogin } = useAuth();
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getDeviceInfo().then(setDevice, (e: unknown) => setError(errorMessage(e)));
  }, []);

  if (!pendingFirstLogin) {
    return (
      <ScrollView contentContainerStyle={styles.page}>
        <Notice>Start from the sign-in screen with your roll number and temporary password.</Notice>
        <Button label="Back to sign in" onPress={() => router.replace('/login')} />
      </ScrollView>
    );
  }

  const submit = async () => {
    if (!device) return;
    setFieldError(null);
    setError(null);
    if (newPassword !== confirm) {
      setFieldError('The two passwords do not match.');
      return;
    }
    const parsed = FirstLoginRequestSchema.safeParse({
      rollNumber: pendingFirstLogin.rollNumber,
      temporaryPassword: pendingFirstLogin.temporaryPassword,
      newPassword,
      device,
    });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? 'Check the new password.');
      return;
    }
    setBusy(true);
    try {
      const result = await api.firstLogin(parsed.data);
      if (result.status === 'bound') {
        const login = await completeFirstLogin(pendingFirstLogin.rollNumber, newPassword);
        if (login.status !== 'signed-in') setError('Password set, but sign-in failed. Go back and sign in again.');
      } else if (result.status === 'pending-approval') {
        setPending(true);
      } else {
        setError(BIND_REJECTION_TEXT[result.reason]);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const back = () => {
    cancelFirstLogin();
    router.back();
  };

  if (pending) {
    return (
      <ScrollView contentContainerStyle={styles.page}>
        <Notice tone="warn">
          Your account is already linked to another phone. The Placement Officer must approve moving it to this phone.
          Try signing in again after they confirm.
        </Notice>
        <Button label="Back to sign in" onPress={back} kind="secondary" />
      </ScrollView>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <Text style={styles.intro}>
          Choose your own password. Your account will also be linked to this phone: attendance can only be recorded
          from a linked phone, and moving to another phone needs the Placement Officer&apos;s approval.
        </Text>

        <Card title="New password">
          <Row label="Roll number" value={pendingFirstLogin.rollNumber} />
          <Field
            label="New password"
            value={newPassword}
            onChange={setNewPassword}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="new-password"
            textContentType="newPassword"
            hint={`At least ${PASSWORD_MIN_LENGTH} characters, with a letter and a digit.`}
          />
          <Field
            label="Repeat new password"
            value={confirm}
            onChange={setConfirm}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            error={fieldError}
          />
        </Card>

        <Card title="This phone">
          {device ? (
            <>
              <Row label="Phone" value={device.model ?? 'Unknown'} />
              <Row label="System" value={`${device.platform} ${device.osVersion ?? ''}`.trim()} />
              <Row label="App version" value={device.appVersion} />
              <Text style={styles.muted}>
                Only an app-generated install ID and the details above are sent. No phone number, IMEI or contacts.
              </Text>
            </>
          ) : (
            <Text style={styles.muted}>Reading device details…</Text>
          )}
        </Card>

        {error ? <Notice tone="bad">{error}</Notice> : null}
        <Button
          label={busy ? 'Saving…' : 'Set password and link this phone'}
          onPress={() => void submit()}
          disabled={busy || !device}
        />
        <Button label="Cancel" onPress={back} kind="link" />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
