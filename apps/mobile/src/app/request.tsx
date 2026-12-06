import {
  EXCEPTION_REASON_MIN_LENGTH,
  ExceptionRequestSchema,
  GrievanceSchema,
} from '@cpm/shared';
import { useCallback, useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';

import { api, type ExceptionType, type StudentRequest } from '@/api';
import { useAuth, useSession } from '@/auth/context';
import { formatLocalDate, localDate, localToIso } from '@/lib/time';
import { Button, Card, Choice, Field, Notice, Row, errorMessage, styles } from '@/ui/kit';

type Kind = 'exception' | 'grievance';

const KIND_OPTIONS = [
  { value: 'exception', label: 'Leave / off-site duty' },
  { value: 'grievance', label: 'Grievance / correction' },
] as const;

const STATUS_TEXT: Record<StudentRequest['status'], string> = {
  requested: 'Awaiting approval',
  approved: 'Approved',
  rejected: 'Rejected',
  open: 'Open',
  resolved: 'Resolved',
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export default function RequestScreen() {
  const { handleAuthError } = useAuth();
  const session = useSession();
  const [kind, setKind] = useState<Kind>('exception');
  const [types, setTypes] = useState<ExceptionType[]>([]);
  const [requests, setRequests] = useState<StudentRequest[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Exception fields. Dates/times are IST wall clock, typed as text until a date picker is added.
  const today = localDate();
  const [typeId, setTypeId] = useState<string | null>(null);
  const [startDate, setStartDate] = useState(today);
  const [startTime, setStartTime] = useState('08:00');
  const [endDate, setEndDate] = useState(today);
  const [endTime, setEndTime] = useState('14:00');
  const [reason, setReason] = useState('');

  // Grievance fields.
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [relatedDate, setRelatedDate] = useState('');

  const load = useCallback(async () => {
    try {
      const [t, r] = await Promise.all([
        api.listExceptionTypes(session.accessToken),
        api.listRequests(session.accessToken),
      ]);
      setTypes(t);
      setRequests(r);
    } catch (e) {
      if (!(await handleAuthError(e))) setError(errorMessage(e));
    }
  }, [session.accessToken, handleAuthError]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const submit = async () => {
    setError(null);
    try {
      let send: () => Promise<StudentRequest>;
      if (kind === 'exception') {
        if (!typeId) throw new Error('Choose the type of request.');
        if (!DATE_RE.test(startDate) || !DATE_RE.test(endDate)) throw new Error('Dates must look like 2026-12-31.');
        const parsed = ExceptionRequestSchema.safeParse({
          exceptionTypeId: typeId,
          startsAt: localToIso(startDate, startTime),
          endsAt: localToIso(endDate, endTime),
          reason,
        });
        if (!parsed.success) throw new Error(friendly(parsed.error.issues[0]));
        send = () => api.submitException(session.accessToken, parsed.data);
      } else {
        if (relatedDate && !DATE_RE.test(relatedDate)) throw new Error('Date must look like 2026-12-31, or leave it empty.');
        const parsed = GrievanceSchema.safeParse({ subject, body, relatedDate: relatedDate || undefined });
        if (!parsed.success) throw new Error(friendly(parsed.error.issues[0]));
        send = () => api.submitGrievance(session.accessToken, parsed.data);
      }
      setBusy(true);
      await send();
      setReason('');
      setSubject('');
      setBody('');
      setRelatedDate('');
      Alert.alert('Sent', 'Your request was sent to the Placement Officer.');
      await load();
    } catch (e) {
      if (!(await handleAuthError(e))) {
        setError(e instanceof RangeError ? 'Times must look like 08:30 (24-hour).' : errorMessage(e));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <Text style={styles.intro}>
          Ask for leave or approved off-site duty, or raise a grievance or a correction to your attendance. The Placement
          Officer reviews every request.
        </Text>
        <Choice options={KIND_OPTIONS} value={kind} onChange={setKind} />

        {kind === 'exception' ? (
          <Card title="Leave or off-site duty">
            <Text style={styles.rowLabel}>Type</Text>
            <Choice options={types.map((t) => ({ value: t.id, label: t.name }))} value={typeId} onChange={setTypeId} />
            <View style={styles.buttonRow}>
              <View style={{ flex: 1 }}>
                <Field label="From date" value={startDate} onChange={setStartDate} placeholder="YYYY-MM-DD" />
              </View>
              <View style={{ flex: 1 }}>
                <Field label="Time (IST)" value={startTime} onChange={setStartTime} placeholder="HH:MM" />
              </View>
            </View>
            <View style={styles.buttonRow}>
              <View style={{ flex: 1 }}>
                <Field label="To date" value={endDate} onChange={setEndDate} placeholder="YYYY-MM-DD" />
              </View>
              <View style={{ flex: 1 }}>
                <Field label="Time (IST)" value={endTime} onChange={setEndTime} placeholder="HH:MM" />
              </View>
            </View>
            <Field
              label="Reason"
              value={reason}
              onChange={setReason}
              multiline
              hint={`At least ${EXCEPTION_REASON_MIN_LENGTH} characters. Mention who approved off-site duty, if anyone.`}
            />
          </Card>
        ) : (
          <Card title="Grievance or correction">
            <Field label="Subject" value={subject} onChange={setSubject} />
            <Field label="Details" value={body} onChange={setBody} multiline />
            <Field
              label="Date it concerns (optional)"
              value={relatedDate}
              onChange={setRelatedDate}
              placeholder="YYYY-MM-DD"
            />
          </Card>
        )}

        {error ? <Notice tone="bad">{error}</Notice> : null}
        <Button label={busy ? 'Sending…' : 'Send request'} onPress={() => void submit()} disabled={busy} />

        <Card title="My requests">
          {requests.length === 0 ? <Text style={styles.muted}>None yet.</Text> : null}
          {requests.map((r) => (
            <View key={r.id} style={{ gap: 2 }}>
              <Text style={styles.body}>{r.title}</Text>
              <Row
                label={`${r.kind === 'exception' ? 'Request' : 'Grievance'} · ${formatLocalDate(localDate(Date.parse(r.createdAt)))}`}
                value={STATUS_TEXT[r.status]}
                tone={r.status === 'approved' || r.status === 'resolved' ? 'good' : r.status === 'rejected' ? 'bad' : undefined}
              />
            </View>
          ))}
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function friendly(issue: { path: PropertyKey[]; message: string } | undefined): string {
  if (!issue) return 'Check the form.';
  const field = String(issue.path[0] ?? '');
  const names: Record<string, string> = {
    reason: 'Reason',
    endsAt: 'End',
    subject: 'Subject',
    body: 'Details',
    relatedDate: 'Date',
  };
  if (field === 'endsAt') return 'The end must be after the start.';
  return names[field] ? `${names[field]}: ${issue.message}` : issue.message;
}
