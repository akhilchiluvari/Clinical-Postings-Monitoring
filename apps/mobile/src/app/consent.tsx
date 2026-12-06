import { ConsentRecordSchema, type ConsentRecord } from '@cpm/shared';
import { useState } from 'react';
import { Alert, ScrollView, Switch, Text, View } from 'react-native';

import { api } from '@/api';
import { useAuth, useSession } from '@/auth/context';
import { appVersion } from '@/auth/device';
import { CONSENT_SECTIONS } from '@/consent/text';
import { Button, Card, Field, Notice, colors, errorMessage, styles } from '@/ui/kit';

export default function ConsentScreen() {
  const { consent, refreshConsent, signOut, handleAuthError } = useAuth();
  const session = useSession();
  const guardianRequired = consent?.guardianRequired ?? false;
  const [agreed, setAgreed] = useState(false);
  const [guardianName, setGuardianName] = useState('');
  const [guardianRelationship, setGuardianRelationship] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!consent) return null;

  const send = async (accepted: boolean) => {
    setError(null);
    const record: ConsentRecord = {
      consentVersionId: consent.version.id,
      accepted,
      givenByGuardian: accepted && guardianRequired,
      guardianName: accepted && guardianRequired ? guardianName.trim() || undefined : undefined,
      guardianRelationship: accepted && guardianRequired ? guardianRelationship.trim() || undefined : undefined,
      appVersion: appVersion(),
    };
    if (accepted && guardianRequired && !record.guardianName) {
      setError('Enter the name of the parent or guardian giving consent.');
      return;
    }
    const parsed = ConsentRecordSchema.safeParse(record);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the form.');
      return;
    }
    setBusy(true);
    try {
      await api.submitConsent(session.accessToken, parsed.data);
      if (accepted) {
        await refreshConsent();
      } else {
        Alert.alert(
          'Consent declined',
          'Location attendance will not be recorded for you. Your posting attendance will be verified through the process the University sets. You can give consent later from this screen.',
        );
      }
    } catch (e) {
      if (!(await handleAuthError(e))) setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>Location and photo verification consent</Text>
      <Text style={styles.muted}>Consent version {consent.version.label}</Text>
      {consent.accepted === false ? (
        <Notice tone="warn">You previously declined. You can read it again and give consent below.</Notice>
      ) : null}

      {CONSENT_SECTIONS.map((section) => (
        <Card key={section.heading} title={section.heading}>
          {section.points.map((p) => (
            <Text key={p} style={styles.body}>
              • {p}
            </Text>
          ))}
        </Card>
      ))}

      {guardianRequired ? (
        <Card title="Parent or guardian consent">
          <Text style={styles.body}>
            You are under 18, so a parent or guardian must give this consent with you (and sign the separate guardian
            letter).
          </Text>
          <Field label="Parent or guardian's full name" value={guardianName} onChange={setGuardianName} autoCapitalize="words" />
          <Field
            label="Relationship (optional)"
            value={guardianRelationship}
            onChange={setGuardianRelationship}
            placeholder="e.g. Father, Mother, Guardian"
            autoCapitalize="words"
          />
        </Card>
      ) : null}

      <Card>
        <View style={[styles.row, { alignItems: 'center' }]}>
          <Text style={[styles.body, { flex: 1 }]}>
            {guardianRequired
              ? 'We (student and parent/guardian) have read and understood the above and agree.'
              : 'I have read and understood the above and agree, only for verifying my clinical posting attendance.'}
          </Text>
          <Switch
            value={agreed}
            onValueChange={setAgreed}
            trackColor={{ true: colors.primary }}
            accessibilityLabel="I agree"
          />
        </View>
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <Button label={busy ? 'Saving…' : 'Give consent'} onPress={() => void send(true)} disabled={busy || !agreed} />
        <Button label="Decline" onPress={() => void send(false)} kind="secondary" disabled={busy} />
        <Button label="Sign out" onPress={() => void signOut()} kind="link" disabled={busy} />
      </Card>
    </ScrollView>
  );
}
