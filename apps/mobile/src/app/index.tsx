import { CheckInRequestSchema, CheckOutRequestSchema, type CheckInRejectionReason, type CheckOutRejectionReason } from '@cpm/shared';
import { Link, router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, AppState, RefreshControl, ScrollView, Text, View } from 'react-native';
import type { LocationObject } from 'expo-location';

import { api, isMockApi, type TodayView } from '@/api';
import { mockEndShiftSoon, mockMoveShiftToNow, mockReset } from '@/api/mock';
import { useAuth, useSession } from '@/auth/context';
import { getInstallId } from '@/auth/storage';
import { formatDuration, formatLocalDate, formatTime } from '@/lib/time';
import { currentFix, ensureTrackingPermissions } from '@/tracking/permissions';
import { enqueueSamples, pendingCounts } from '@/tracking/queue';
import { reconcileTracking, startShiftTracking, stopShiftTracking, trackingStatus, type TrackingStatus } from '@/tracking/tracker';
import { flushEvidence } from '@/tracking/upload';
import { Button, Card, Notice, Row, errorMessage, styles } from '@/ui/kit';

const REFRESH_MS = 30_000;

const CHECK_IN_REJECTIONS: Record<CheckInRejectionReason, string> = {
  'outside-boundary': 'You are not inside the hospital boundary. Move inside and try again.',
  'outside-shift-window': 'Check-in is only open during your shift window.',
  'not-scheduled': 'You have no posting scheduled now.',
  'device-not-bound': 'This phone is not the one linked to your account.',
  'mocked-location': 'A location-faking app was detected. Turn it off and try again. This attempt was recorded.',
  'already-checked-in': 'You are already checked in.',
  'accuracy-too-low': 'Your location is not precise enough. Step near a window or outside for a moment and retry.',
  'ward-qr-invalid': 'The ward QR code was not valid.',
  'consent-missing': 'Consent is needed before attendance can be recorded.',
};

const CHECK_OUT_REJECTIONS: Record<CheckOutRejectionReason, string> = {
  'session-not-found': 'No open check-in was found.',
  'already-checked-out': 'You have already checked out.',
  'device-not-bound': 'This phone is not the one linked to your account.',
  'outside-boundary': 'Check out from inside the hospital boundary.',
  'mocked-location': 'A location-faking app was detected. Turn it off and try again.',
  'accuracy-too-low': 'Your location is not precise enough. Retry in a moment.',
  'ward-qr-invalid': 'The ward QR code was not valid.',
};

type Phase = 'not-scheduled' | 'before-window' | 'check-in-open' | 'checked-in' | 'checked-out' | 'closed';

function phaseOf(today: TodayView, now: number): Phase {
  if (!today.posting) return 'not-scheduled';
  if (today.session && today.session.checkedOutAt === null) return 'checked-in';
  if (now < Date.parse(today.posting.checkInOpensAt)) return 'before-window';
  if (now > Date.parse(today.posting.checkInClosesAt)) return today.session ? 'checked-out' : 'closed';
  return today.session ? 'checked-out' : 'check-in-open';
}

const PHASE_TEXT: Record<Phase, string> = {
  'not-scheduled': 'No shift today',
  'before-window': 'Shift not started',
  'check-in-open': 'Not checked in',
  'checked-in': 'Checked in',
  'checked-out': 'Checked out',
  closed: 'Shift over, no check-in',
};

const sampleFrom = (fix: LocationObject) => ({
  recordedAt: fix.timestamp,
  latitude: fix.coords.latitude,
  longitude: fix.coords.longitude,
  accuracyMeters: fix.coords.accuracy,
  mocked: fix.mocked === true,
});

export default function TodayScreen() {
  const { signOut, handleAuthError } = useAuth();
  const session = useSession();
  const [today, setToday] = useState<TodayView | null>(null);
  const [tracking, setTracking] = useState<TrackingStatus | null>(null);
  const [queued, setQueued] = useState<{ samples: number; events: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const view = await api.getToday(session.accessToken);
      await reconcileTracking(view.session);
      await flushEvidence(api, session.accessToken);
      const [status, counts] = await Promise.all([trackingStatus(), pendingCounts()]);
      setToday(view);
      setTracking(status);
      setQueued(counts);
      setNow(Date.now());
      setError(null);
    } catch (e) {
      if (!(await handleAuthError(e))) setError(errorMessage(e));
    }
  }, [session.accessToken, handleAuthError]);

  useEffect(() => {
    const first = setTimeout(() => void refresh(), 0);
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      sub.remove();
    };
  }, [refresh]);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    try {
      await task();
    } catch (e) {
      if (!(await handleAuthError(e))) Alert.alert('Something went wrong', errorMessage(e));
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  /** Permissions first: without "Allow all the time" the shift can't be recorded with the screen off. */
  const permissionsOk = async (): Promise<boolean> => {
    const problem = await ensureTrackingPermissions();
    if (problem === 'foreground-denied') {
      Alert.alert('Location permission needed', 'Allow location access so the app can confirm you are at the hospital.');
      return false;
    }
    if (problem === 'background-denied') {
      Alert.alert(
        'Allow location all the time',
        'Set location access to "Allow all the time" so your attendance keeps recording with the screen off. It is only used during your shift.',
      );
      return false;
    }
    return true;
  };

  const resume = async () => {
    const posting = today?.posting;
    const open = today?.session;
    if (!posting || !open || open.checkedOutAt !== null) return;
    if (!(await permissionsOk())) return;
    await startShiftTracking({
      sessionId: open.sessionId,
      trackingUntil: open.trackingUntil,
      sampleIntervalSeconds: posting.sampleIntervalSeconds,
      site: posting.site,
    });
  };

  const checkIn = () =>
    run(async () => {
      const posting = today?.posting;
      if (!posting) return;
      if (!(await permissionsOk())) return;
      const fix = await currentFix();
      const parsed = CheckInRequestSchema.safeParse({
        postingId: posting.postingId,
        installId: await getInstallId(),
        clientTime: new Date().toISOString(),
        position: { latitude: fix.coords.latitude, longitude: fix.coords.longitude },
        accuracyMeters: fix.coords.accuracy !== null && fix.coords.accuracy >= 0 ? fix.coords.accuracy : null,
        mocked: fix.mocked === true,
      });
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Could not read your location.');
      const result = await api.checkIn(session.accessToken, parsed.data);
      if (result.status === 'accepted') {
        await startShiftTracking({
          sessionId: result.sessionId,
          trackingUntil: result.trackingUntil,
          sampleIntervalSeconds: posting.sampleIntervalSeconds,
          site: posting.site,
        });
        await enqueueSamples(result.sessionId, [sampleFrom(fix)]);
      } else if (result.reason === 'already-checked-in' && result.sessionId && today?.session) {
        await resume();
      } else {
        Alert.alert('Check-in not accepted', CHECK_IN_REJECTIONS[result.reason]);
      }
    });

  const checkOut = () =>
    run(async () => {
      const open = today?.session;
      if (!open) return;
      const fix = await currentFix();
      const parsed = CheckOutRequestSchema.safeParse({
        sessionId: open.sessionId,
        installId: await getInstallId(),
        clientTime: new Date().toISOString(),
        position: { latitude: fix.coords.latitude, longitude: fix.coords.longitude },
        accuracyMeters: fix.coords.accuracy !== null && fix.coords.accuracy >= 0 ? fix.coords.accuracy : null,
        mocked: fix.mocked === true,
      });
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Could not read your location.');
      // Queue the final fix before closing the session so it falls inside the tracking window.
      await enqueueSamples(open.sessionId, [sampleFrom(fix)]);
      await flushEvidence(api, session.accessToken);
      const result = await api.checkOut(session.accessToken, parsed.data);
      if (result.status === 'accepted' || result.reason === 'already-checked-out') {
        await stopShiftTracking('check-out');
      } else {
        Alert.alert('Check-out not accepted', CHECK_OUT_REJECTIONS[result.reason]);
      }
    });

  const confirmCheckOut = () =>
    Alert.alert('Check out now?', 'Location recording stops at check-out. Time after this does not count.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Check out', style: 'destructive', onPress: () => void checkOut() },
    ]);

  const onPullRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  const phase = today ? phaseOf(today, now) : null;
  const posting = today?.posting ?? null;
  const open = today?.session && today.session.checkedOutAt === null ? today.session : null;
  const trackingOn = tracking?.running === true && tracking.state !== null;

  return (
    <ScrollView
      contentContainerStyle={styles.page}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onPullRefresh} />}
    >
      {isMockApi ? <Text style={styles.mockBadge}>MOCK DATA</Text> : null}
      <Text style={styles.title}>Hello, {session.studentName}</Text>
      {today ? <Text style={styles.muted}>{formatLocalDate(today.date)} · {session.rollNumber}</Text> : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}

      {!today ? (
        <ActivityIndicator style={{ marginTop: 24 }} />
      ) : (
        <>
          <Card title="Today's posting">
            {posting ? (
              <>
                <Row label="Hospital" value={posting.hospitalName} />
                <Row label="Site" value={posting.siteName} />
                {posting.wardName ? <Row label="Ward" value={posting.wardName} /> : null}
                <Row label="Shift" value={`${formatTime(posting.shiftStart)} – ${formatTime(posting.shiftEnd)}`} />
                <Row
                  label="Check-in open"
                  value={`${formatTime(posting.checkInOpensAt)} – ${formatTime(posting.checkInClosesAt)}`}
                />
              </>
            ) : (
              <Text style={styles.body}>{today.dayNote ?? 'You have no posting scheduled today.'}</Text>
            )}
          </Card>

          <Card title="Status">
            <Row
              label="Attendance"
              value={phase ? PHASE_TEXT[phase] : '—'}
              tone={phase === 'checked-in' ? 'good' : phase === 'closed' ? 'bad' : undefined}
            />
            {today.session ? (
              <Row
                label="Checked in"
                value={`${formatTime(today.session.checkedInAt)}${today.session.checkedOutAt ? ` · out ${formatTime(today.session.checkedOutAt)}` : ''}`}
              />
            ) : null}
            <Row
              label="Location recording"
              value={
                trackingOn && tracking?.state
                  ? `On until ${formatTime(tracking.state.trackingUntil)}`
                  : 'Off'
              }
              tone={trackingOn ? 'good' : undefined}
            />
            {trackingOn && tracking?.state ? (
              <Text style={styles.muted}>
                Stops automatically in {formatDuration(tracking.state.trackingUntil - now)} or when you check out.
              </Text>
            ) : null}
            {queued && queued.samples + queued.events > 0 ? (
              <Text style={styles.muted}>
                {queued.samples + queued.events} reading(s) waiting to upload. They are sent when you are online.
              </Text>
            ) : null}
            <Text style={styles.muted}>The result for the day is worked out by the university server after the shift.</Text>

            {phase === 'check-in-open' ? (
              <Button label={busy ? 'Checking in…' : 'Check in'} onPress={() => void checkIn()} disabled={busy} />
            ) : null}
            {phase === 'checked-in' && open ? (
              <>
                {!trackingOn && Date.parse(open.trackingUntil) > now ? (
                  <>
                    <Notice tone="warn">Location recording is not running. Tap Resume so your attendance keeps counting.</Notice>
                    <Button label="Resume recording" onPress={() => void run(resume)} disabled={busy} />
                  </>
                ) : null}
                <Button label={busy ? 'Working…' : 'Check out'} onPress={confirmCheckOut} kind="danger" disabled={busy} />
              </>
            ) : null}
            {phase === 'checked-out' ? (
              <Button label={busy ? 'Checking in…' : 'Check in again'} onPress={() => void checkIn()} kind="secondary" disabled={busy} />
            ) : null}
          </Card>

          <Notice>
            Your location is recorded only during your scheduled shift: from check-in until check-out or the end of the
            shift. A notification is shown whenever it is on. Nothing is recorded on days off, holidays or approved leave.
          </Notice>
        </>
      )}

      <View style={styles.buttonRow}>
        <Button label="My attendance" onPress={() => router.push('/history')} kind="secondary" />
        <Button label="Requests" onPress={() => router.push('/request')} kind="secondary" />
      </View>

      {isMockApi ? (
        <Card title="Mock tools (development only)">
          <Text style={styles.muted}>The placeholder shift is 08:00–14:00 IST, Mon–Sat. Use these to try the flow at any time.</Text>
          <Button label="Move today's shift to now (2 h)" onPress={() => void run(() => mockMoveShiftToNow())} kind="secondary" disabled={busy} />
          <Button label="End today's shift in 1 minute" onPress={() => void run(mockEndShiftSoon)} kind="secondary" disabled={busy} />
          <Button
            label="Reset mock server"
            onPress={() =>
              Alert.alert('Reset mock server?', 'Fake accounts go back to their temporary passwords and you are signed out.', [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Reset',
                  style: 'destructive',
                  onPress: () =>
                    void (async () => {
                      await mockReset();
                      await signOut();
                    })(),
                },
              ])
            }
            kind="link"
            disabled={busy}
          />
        </Card>
      ) : null}

      <Button label="Sign out" onPress={() => void signOut()} kind="link" disabled={busy || open !== null} />
      {open ? <Text style={[styles.muted, { textAlign: 'center' }]}>Check out before signing out.</Text> : null}
      <Link href="/field-test" style={[styles.muted, { textAlign: 'center', paddingVertical: 8 }]}>
        Developer: background location field test
      </Link>
    </ScrollView>
  );
}
