import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider, useAuth } from '../hooks/useAuth';
import { onNotificationTap, registerPushToken, setupNotificationHandler } from '../services/notifications';
import { colors } from '../constants/theme';

function Gate() {
  const { loading, isStaff, session } = useAuth();
  const segments = useSegments(); const router = useRouter();
  useEffect(() => {
    // Unverified or non-staff users can never stay inside the firefighter area (RLS enforces this server-side too).
    if (!loading && segments[0] === '(firefighter)' && !isStaff) router.replace('/');
  }, [loading, isStaff, segments]);

  // Push: foreground banners, device token registration (per signed-in user),
  // and tap-to-incident navigation.
  useEffect(() => { setupNotificationHandler(); }, []);
  const userId = session?.user.id;
  useEffect(() => { if (userId) void registerPushToken(); }, [userId]);
  useEffect(() => onNotificationTap((data) => {
    const incidentId = data.incident_id;
    if (typeof incidentId !== 'string') return;
    const assignmentId = data.assignment_id;
    if (isStaff) {
      if (typeof assignmentId === 'string') router.push(`/(firefighter)/incident-details?id=${assignmentId}`);
      else router.push('/(firefighter)/incidents');
    } else {
      router.push('/(citizen)/incident-history');
    }
  }), [isStaff, router]);
  if (loading) return <View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator color={colors.red} size="large" /></View>;
  return <Stack screenOptions={{ headerShown: false }} />;
}
export default function RootLayout() {
  return (<AuthProvider><StatusBar style="dark" /><Gate /></AuthProvider>);
}
