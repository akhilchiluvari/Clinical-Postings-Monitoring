import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, Text, View } from 'react-native';

import { api, isMockApi, type HistoryDay } from '@/api';
import { useAuth, useSession } from '@/auth/context';
import { formatLocalDate, formatTime } from '@/lib/time';
import { Button, Card, Notice, Row, errorMessage, styles } from '@/ui/kit';
import { router } from 'expo-router';

const STATUS_TEXT: Record<HistoryDay['status'], string> = {
  pending: 'Being calculated',
  present: 'Present',
  partial: 'Partial',
  absent: 'Absent',
  excused: 'Excused',
  leave: 'Leave',
  holiday: 'Holiday',
  'not-scheduled': 'No posting',
  'insufficient-data': 'Not enough data',
};

function tone(status: HistoryDay['status']): 'good' | 'bad' | 'warn' | undefined {
  if (status === 'present') return 'good';
  if (status === 'absent') return 'bad';
  if (status === 'partial' || status === 'insufficient-data') return 'warn';
  return undefined;
}

export default function HistoryScreen() {
  const { handleAuthError } = useAuth();
  const session = useSession();
  const [days, setDays] = useState<HistoryDay[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setDays(await api.getHistory(session.accessToken));
      setError(null);
    } catch (e) {
      if (!(await handleAuthError(e))) setError(errorMessage(e));
    }
  }, [session.accessToken, handleAuthError]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  return (
    <FlatList
      contentContainerStyle={styles.page}
      data={days ?? []}
      keyExtractor={(d) => d.date}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      ListHeaderComponent={
        <View style={{ gap: 12 }}>
          {isMockApi ? <Text style={styles.mockBadge}>MOCK DATA</Text> : null}
          <Text style={styles.intro}>
            Your daily results, as calculated by the university server from your check-ins and location readings. If
            something looks wrong, raise a correction request.
          </Text>
          {error ? <Notice tone="bad">{error}</Notice> : null}
          {!days && !error ? <ActivityIndicator /> : null}
        </View>
      }
      ListEmptyComponent={days ? <Text style={styles.muted}>No attendance recorded yet.</Text> : undefined}
      renderItem={({ item }) => (
        <Card title={formatLocalDate(item.date)}>
          <Row label="Result" value={STATUS_TEXT[item.status]} tone={tone(item.status)} />
          {item.hospitalName ? <Row label="Hospital" value={item.hospitalName} /> : null}
          {item.checkedInAt ? (
            <Row
              label="Check-in / out"
              value={`${formatTime(item.checkedInAt)} – ${item.checkedOutAt ? formatTime(item.checkedOutAt) : '—'}`}
            />
          ) : null}
          {item.presentRatio !== null ? <Row label="Time inside" value={`${Math.round(item.presentRatio * 100)}%`} /> : null}
          {item.flaggedForReview ? <Row label="Review" value="Being reviewed by the Placement Officer" tone="warn" /> : null}
          {item.note ? <Text style={styles.muted}>{item.note}</Text> : null}
        </Card>
      )}
      ListFooterComponent={
        <Button label="Raise a correction request" onPress={() => router.push('/request')} kind="secondary" />
      }
      ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
    />
  );
}
