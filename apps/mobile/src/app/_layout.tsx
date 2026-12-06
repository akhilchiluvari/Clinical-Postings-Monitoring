// Must be the first imports: register background tasks before anything else runs.
import '@/field-test/tasks';
import '@/tracking/tasks';

import { SplashScreen, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { AuthProvider, useAuth } from '@/auth/context';
import { colors } from '@/ui/kit';

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  return (
    <AuthProvider>
      <StatusBar style="dark" />
      <RootStack />
    </AuthProvider>
  );
}

function RootStack() {
  const { status } = useAuth();

  useEffect(() => {
    if (status !== 'loading') void SplashScreen.hideAsync();
  }, [status]);

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.page },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.page },
      }}
    >
      <Stack.Protected guard={status === 'ready'}>
        <Stack.Screen name="index" options={{ title: 'Today' }} />
        <Stack.Screen name="history" options={{ title: 'My attendance' }} />
        <Stack.Screen name="request" options={{ title: 'Requests' }} />
      </Stack.Protected>
      <Stack.Protected guard={status === 'needs-consent'}>
        <Stack.Screen name="consent" options={{ title: 'Consent', headerBackVisible: false }} />
      </Stack.Protected>
      <Stack.Protected guard={status === 'signed-out' || status === 'loading'}>
        <Stack.Screen name="login" options={{ title: 'Sign in' }} />
        <Stack.Screen name="first-login" options={{ title: 'First sign-in' }} />
      </Stack.Protected>
      {/* Background-location field test (docs/field-test.md); reachable whether or not signed in. */}
      <Stack.Screen name="field-test" options={{ title: 'Background location test' }} />
    </Stack>
  );
}
