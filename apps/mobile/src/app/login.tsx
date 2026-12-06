import { Link, router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text } from 'react-native';

import { isMockApi } from '@/api';
import { MOCK_ACCOUNTS } from '@/api/mock';
import { useAuth } from '@/auth/context';
import { Button, Card, Field, Notice, errorMessage, styles } from '@/ui/kit';

const REJECTION_TEXT = {
  'invalid-credentials': 'Roll number or password is incorrect.',
  'account-disabled': 'This account is disabled. Contact the Placement Officer.',
  'device-not-bound':
    'Your account is linked to a different phone. Ask the Placement Officer to move it to this phone.',
  'device-revoked': 'This phone was removed from your account. Contact the Placement Officer.',
} as const;

export default function LoginScreen() {
  const { login } = useAuth();
  const [rollNumber, setRollNumber] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!rollNumber.trim() || !password) {
      setError('Enter your roll number and password.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await login(rollNumber, password);
      if (result.status === 'first-login-required') router.push('/first-login');
      else if (result.status === 'rejected') setError(REJECTION_TEXT[result.reason]);
      // signed-in: the root layout's guards switch to the next screen.
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Clinical posting attendance</Text>
        <Text style={styles.intro}>
          Sign in with your university roll number. On your first sign-in, use the temporary password from the
          Placement Officer.
        </Text>
        <Card>
          <Field
            label="Roll number"
            value={rollNumber}
            onChange={setRollNumber}
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="username"
            textContentType="username"
          />
          <Field
            label="Password"
            value={password}
            onChange={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="current-password"
            textContentType="password"
            onSubmitEditing={() => void submit()}
          />
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <Button label={busy ? 'Signing in…' : 'Sign in'} onPress={() => void submit()} disabled={busy} />
          <Text style={styles.muted}>Forgot your password or changed phone? Contact the Placement Officer.</Text>
        </Card>

        {isMockApi ? (
          <Notice tone="warn">
            {`MOCK MODE — fake data only.\nTry ${MOCK_ACCOUNTS.map((a) => `${a.rollNumber} / ${a.temporaryPassword} (${a.isMinor ? 'minor' : 'adult'})`).join(', ')}.`}
          </Notice>
        ) : null}

        <Link href="/field-test" style={[styles.muted, { textAlign: 'center', paddingVertical: 8 }]}>
          Developer: background location field test
        </Link>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
