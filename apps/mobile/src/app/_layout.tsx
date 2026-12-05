// Must be the first import: registers background tasks before anything else runs.
import '@/field-test/tasks';

import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

export default function RootLayout() {
  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: '#F7F8FA' },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: '#F7F8FA' },
        }}
      >
        <Stack.Screen name="index" options={{ title: 'Background location test' }} />
      </Stack>
    </>
  );
}
