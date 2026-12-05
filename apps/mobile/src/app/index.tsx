import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  askToIgnoreBatteryOptimization,
  openAppSettings,
  openDontKillMyApp,
  readPhoneStatus,
  type PhoneStatus,
} from '@/field-test/phone-setup';
import { buildReport, exportText, type FieldTestReport } from '@/field-test/report';
import {
  currentPosition,
  ensurePermissions,
  isFieldTestRunning,
  loadConfig,
  startFieldTest,
  stopFieldTest,
  type FieldTestConfig,
} from '@/field-test/session';
import { clearLog, readEvents, readSamples, type LogEvent } from '@/field-test/store';
import type { LatLng } from '@cpm/shared';

const REFRESH_MS = 15_000;

function formatDuration(ms: number): string {
  const totalMinutes = Math.round(ms / 60_000);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

const formatTime = (ms: number) =>
  new Date(ms).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

const percent = (value: number | null) => (value === null ? '—' : `${Math.round(value * 100)}%`);

export default function FieldTestScreen() {
  const [phone, setPhone] = useState<PhoneStatus | null>(null);
  const [config, setConfig] = useState<FieldTestConfig | null>(null);
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<FieldTestReport | null>(null);
  const [events, setEvents] = useState<LogEvent[]>([]);
  const [center, setCenter] = useState<LatLng | null>(null);
  const [radius, setRadius] = useState('100');
  const [interval, setIntervalSeconds] = useState('60');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = useCallback(async () => {
    const [phoneStatus, savedConfig, isRunning, recentEvents] = await Promise.all([
      readPhoneStatus(),
      loadConfig(),
      isFieldTestRunning(),
      readEvents(40),
    ]);
    setPhone(phoneStatus);
    setConfig(savedConfig);
    setRunning(isRunning);
    setEvents(recentEvents);
    if (savedConfig) {
      setCenter((c) => c ?? savedConfig.center);
      setReport(buildReport(savedConfig, await readSamples(savedConfig.startedAt), Date.now()));
    }
  }, []);

  // Poll the local log: background tasks write to it while this screen is open.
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
      await refresh();
    } catch (error) {
      Alert.alert('Something went wrong', error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const useMyLocation = () =>
    run(async () => {
      const problem = await ensurePermissions();
      if (problem === 'foreground-denied') {
        Alert.alert('Location permission needed', 'Allow location access to set the test boundary.');
        return;
      }
      const here = await currentPosition();
      setCenter({ latitude: here.coords.latitude, longitude: here.coords.longitude });
    });

  const start = () =>
    run(async () => {
      const radiusMeters = Number(radius);
      const intervalSeconds = Number(interval);
      if (!center) throw new Error('Set the boundary centre first.');
      if (!(radiusMeters >= 30 && radiusMeters <= 2000)) throw new Error('Radius must be 30–2000 m.');
      if (!(intervalSeconds >= 15 && intervalSeconds <= 900)) throw new Error('Interval must be 15–900 s.');
      const problem = await ensurePermissions();
      if (problem) {
        Alert.alert(
          'Allow location all the time',
          'The test needs location access set to "Allow all the time" so it keeps working with the screen off.',
          [{ text: 'Open settings', onPress: openAppSettings }, { text: 'Cancel', style: 'cancel' }],
        );
        return;
      }
      await startFieldTest({ center, radiusMeters, intervalSeconds });
    });

  const stop = () => run(() => stopFieldTest());

  const share = () =>
    run(async () => {
      if (!config || !report) return;
      const samples = await readSamples(config.startedAt);
      const allEvents = await readEvents(1000);
      await Share.share({ message: exportText(report, allEvents, samples) });
    });

  const reset = () =>
    Alert.alert('Clear the test log?', 'All recorded readings and events on this phone will be deleted.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => void run(clearLog) },
    ]);

  const onPullRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  const setupProblems = phone
    ? [
        !phone.locationServicesOn && 'Location is switched off on this phone.',
        phone.backgroundPermission !== 'granted' && 'Location is not set to "Allow all the time".',
        phone.batteryOptimized === true && 'Battery optimisation is on — Android may pause the test.',
      ].filter((p): p is string => Boolean(p))
    : [];

  return (
    <ScrollView
      contentContainerStyle={styles.page}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onPullRefresh} />}
    >
      <Text style={styles.intro}>
        Start a test, lock the phone and carry on as normal for a full shift. This screen shows whether readings kept
        arriving. Nothing is sent anywhere unless you tap Share.
      </Text>

      <Card title="1. Phone setup">
        {phone ? (
          <>
            <Row label="Device" value={phone.device} />
            <Row label="Location access" value={`${phone.foregroundPermission} / background ${phone.backgroundPermission}`} />
            <Row
              label="Battery optimisation"
              value={phone.batteryOptimized === null ? 'n/a' : phone.batteryOptimized ? 'On (bad)' : 'Off (good)'}
            />
            {setupProblems.map((p) => (
              <Text key={p} style={styles.warning}>
                • {p}
              </Text>
            ))}
            <View style={styles.buttonRow}>
              <Button label="Battery settings" onPress={() => void run(askToIgnoreBatteryOptimization)} kind="secondary" />
              <Button label="App permissions" onPress={openAppSettings} kind="secondary" />
            </View>
            <Button label={`Extra steps for this brand`} onPress={openDontKillMyApp} kind="link" />
          </>
        ) : (
          <ActivityIndicator />
        )}
      </Card>

      <Card title="2. Test boundary">
        <Row
          label="Centre"
          value={center ? `${center.latitude.toFixed(5)}, ${center.longitude.toFixed(5)}` : 'Not set'}
        />
        <Button label="Use my current location" onPress={useMyLocation} kind="secondary" disabled={busy || running} />
        <View style={styles.inputs}>
          <Field label="Radius (m)" value={radius} onChange={setRadius} editable={!running} />
          <Field label="Reading every (s)" value={interval} onChange={setIntervalSeconds} editable={!running} />
        </View>
      </Card>

      <Card title="3. Run">
        <Text style={running ? styles.statusOn : styles.statusOff}>{running ? '● Recording' : '○ Not recording'}</Text>
        {running ? (
          <Button label="Stop test" onPress={stop} kind="danger" disabled={busy} />
        ) : (
          <Button label="Start test" onPress={start} kind="primary" disabled={busy || !center} />
        )}
      </Card>

      {report && (
        <Card title="Results">
          <Row label="Started" value={formatTime(report.config.startedAt)} />
          <Row label="Running for" value={formatDuration(report.durationMs)} />
          <Row label="Readings" value={`${report.sampleCount} of ~${report.expectedSampleCount} expected`} />
          <Row
            label="Last reading"
            value={report.lastSampleAgeMs === null ? 'none yet' : `${formatDuration(report.lastSampleAgeMs)} ago`}
          />
          <Row label="Longest silence" value={formatDuration(report.dwell.longestGapMs)} />
          <Row
            label="Inside boundary"
            value={report.dwell.percentInside === null ? '—' : `${report.dwell.percentInside.toFixed(1)}%`}
          />
          <Row label="Unknown time" value={formatDuration(report.dwell.unknownMs)} />
          <Row
            label="Median accuracy"
            value={report.medianAccuracyMeters === null ? '—' : `${Math.round(report.medianAccuracyMeters)} m`}
          />
          <Row label="Mock-location readings" value={String(report.mockedCount)} />
          <Row label="Battery" value={`${percent(report.batteryStart)} → ${percent(report.batteryEnd)}`} />
          {report.gaps.slice(0, 5).map((g) => (
            <Text key={g.from} style={styles.warning}>
              • Silent {formatTime(g.from)} – {formatTime(g.to)} ({formatDuration(g.to - g.from)})
            </Text>
          ))}
          <View style={styles.buttonRow}>
            <Button label="Share results" onPress={share} kind="secondary" disabled={busy} />
            <Button label="Clear log" onPress={reset} kind="secondary" disabled={busy || running} />
          </View>
        </Card>
      )}

      <Card title="Event log">
        {events.length === 0 ? (
          <Text style={styles.muted}>No events yet.</Text>
        ) : (
          events.map((e, i) => (
            <Text key={`${e.at}-${i}`} style={styles.event}>
              {formatTime(e.at)}  {e.kind}
              {e.detail ? ` — ${e.detail}` : ''}
            </Text>
          ))
        )}
      </Card>
    </ScrollView>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

function Field(props: { label: string; value: string; onChange: (v: string) => void; editable: boolean }) {
  return (
    <View style={styles.field}>
      <Text style={styles.rowLabel}>{props.label}</Text>
      <TextInput
        style={[styles.input, !props.editable && styles.inputDisabled]}
        value={props.value}
        onChangeText={props.onChange}
        keyboardType="number-pad"
        editable={props.editable}
      />
    </View>
  );
}

type ButtonKind = 'primary' | 'secondary' | 'danger' | 'link';

function Button(props: { label: string; onPress: () => void; kind: ButtonKind; disabled?: boolean }) {
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled}
      style={({ pressed }) => [
        styles.button,
        styles[props.kind],
        pressed && styles.pressed,
        props.disabled && styles.disabled,
      ]}
    >
      <Text style={[styles.buttonText, props.kind !== 'primary' && props.kind !== 'danger' && styles.buttonTextDark]}>
        {props.label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 12, paddingBottom: 48 },
  intro: { color: '#4A5361', fontSize: 14, lineHeight: 20 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 14, padding: 16, gap: 10, borderWidth: 1, borderColor: '#E6E9EE' },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#14202E' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  rowLabel: { color: '#5D6776', fontSize: 14 },
  rowValue: { color: '#14202E', fontSize: 14, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  warning: { color: '#A15C00', fontSize: 13 },
  muted: { color: '#8A93A0', fontSize: 14 },
  event: { color: '#2C3644', fontSize: 12, fontVariant: ['tabular-nums'] },
  statusOn: { color: '#1C7C3A', fontWeight: '700' },
  statusOff: { color: '#5D6776', fontWeight: '600' },
  inputs: { flexDirection: 'row', gap: 12 },
  field: { flex: 1, gap: 4 },
  input: {
    borderWidth: 1,
    borderColor: '#D3D8E0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: '#14202E',
  },
  inputDisabled: { backgroundColor: '#F1F3F6', color: '#8A93A0' },
  buttonRow: { flexDirection: 'row', gap: 10 },
  button: { flexGrow: 1, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 14, alignItems: 'center' },
  primary: { backgroundColor: '#1F4E79' },
  danger: { backgroundColor: '#B42318' },
  secondary: { backgroundColor: '#EEF2F7' },
  link: { backgroundColor: 'transparent', paddingVertical: 4 },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.4 },
  buttonText: { color: '#FFFFFF', fontWeight: '600', fontSize: 15 },
  buttonTextDark: { color: '#1F4E79' },
});
