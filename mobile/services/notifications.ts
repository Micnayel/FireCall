import { Platform } from 'react-native';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { supabase } from './supabase';

export type AppNotification = {
  id: string;
  incident_id: string | null;
  kind: string;
  title: string | null;
  body: string | null;
  data: Record<string, unknown>;
  is_read: boolean;
  created_at: string;
};

/** Foreground presentation (banner + sound) — call once at startup. */
export function setupNotificationHandler() {
  Notifications.setNotificationHandler({
    handleNotification: async () =>
      ({
        shouldShowAlert: true,
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }) as Notifications.NotificationBehavior,
  });
}

async function ensureAndroidChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('firecall-alerts', {
    name: 'FireCall alerts',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#D32F2F',
  }).catch(() => undefined);
}

/**
 * Requests permission and registers this device's Expo push token with
 * Supabase (register_push_token RPC). Best-effort: returns null when push is
 * unavailable (Expo Go on Android, no EAS projectId yet, permission denied).
 * Never throws — push must never block the app.
 */
export async function registerPushToken(): Promise<string | null> {
  try {
    if (!Device.isDevice) return null;
    await ensureAndroidChannel();
    const existing = await Notifications.getPermissionsAsync();
    let status = existing.status;
    if (status === 'undetermined') status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return null;

    const projectId =
      (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
    const looksReal = !!projectId && /^[0-9a-f-]{36}$/i.test(projectId);
    const { data } = await Notifications.getExpoPushTokenAsync(looksReal ? { projectId } : undefined);
    if (!data) return null;
    const { error } = await supabase.rpc('register_push_token', { p_token: data });
    if (error) return null;
    return data;
  } catch {
    return null;
  }
}

/** Fires when the user taps a push notification. Returns an unsubscribe fn. */
export function onNotificationTap(handler: (data: Record<string, unknown>) => void): () => void {
  const sub = Notifications.addNotificationResponseReceivedListener((res) => {
    handler((res.notification.request.content.data ?? {}) as Record<string, unknown>);
  });
  return () => sub.remove();
}

export async function fetchNotifications(limit = 50): Promise<AppNotification[]> {
  const { data } = await supabase
    .from('notifications')
    .select('id,incident_id,kind,title,body,data,is_read,created_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  return (data as AppNotification[]) ?? [];
}

export async function fetchUnreadCount(): Promise<number> {
  const { count } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('is_read', false);
  return count ?? 0;
}

export async function markNotificationRead(id: string) {
  await supabase.from('notifications').update({ is_read: true }).eq('id', id);
}

export async function markAllNotificationsRead() {
  await supabase.from('notifications').update({ is_read: true }).eq('is_read', false);
}
