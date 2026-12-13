import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider, useAuth } from '../hooks/useAuth';
import { colors } from '../constants/theme';

function Gate() {
  const { loading, isStaff } = useAuth();
  const segments = useSegments(); const router = useRouter();
  useEffect(() => {
    // Unverified or non-staff users can never stay inside the firefighter area (RLS enforces this server-side too).
    if (!loading && segments[0] === '(firefighter)' && !isStaff) router.replace('/');
  }, [loading, isStaff, segments]);
  if (loading) return <View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator color={colors.red} size="large" /></View>;
  return <Stack screenOptions={{ headerShown: false }} />;
}
export default function RootLayout() {
  return (<AuthProvider><StatusBar style="dark" /><Gate /></AuthProvider>);
}
