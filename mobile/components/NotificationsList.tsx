import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  AppNotification, fetchNotifications, markAllNotificationsRead, markNotificationRead,
} from '../services/notifications';
import { useAuth } from '../hooks/useAuth';
import { colors } from '../constants/theme';

function timeAgo(iso: string): string {
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export default function NotificationsList() {
  const router = useRouter();
  const { isStaff } = useAuth();
  const [rows, setRows] = useState<AppNotification[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRows(await fetchNotifications());
  }, []);

  useFocusEffect(useCallback(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]));

  const open = async (n: AppNotification) => {
    if (!n.is_read) {
      setRows((r) => (r ?? []).map((x) => (x.id === n.id ? { ...x, is_read: true } : x)));
      await markNotificationRead(n.id);
    }
    const assignmentId = n.data?.assignment_id;
    if (isStaff && n.incident_id) {
      if (typeof assignmentId === 'string') router.push(`/(firefighter)/incident-details?id=${assignmentId}`);
      else router.push('/(firefighter)/incidents');
    } else if (n.incident_id) {
      router.push('/(citizen)/incident-history');
    }
  };

  const markAll = async () => {
    setRows((r) => (r ?? []).map((x) => ({ ...x, is_read: true })));
    await markAllNotificationsRead();
  };

  if (rows === null) return <ActivityIndicator color={colors.red} style={{ marginTop: 48 }} size="large" />;
  const unread = rows.filter((r) => !r.is_read).length;

  return (
    <View style={s.wrap}>
      <View style={s.head}>
        <Text style={s.count}>{unread > 0 ? `${unread} unread` : 'All caught up'}</Text>
        {unread > 0 && (
          <Pressable onPress={markAll}><Text style={s.markAll}>Mark all read</Text></Pressable>
        )}
      </View>
      <FlatList
        data={rows}
        keyExtractor={(r) => r.id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load().finally(() => setRefreshing(false)); }} tintColor={colors.red} />}
        ListEmptyComponent={<Text style={s.empty}>No notifications yet. Status updates for your reports and assignments will appear here.</Text>}
        renderItem={({ item }) => (
          <Pressable onPress={() => open(item)} style={[s.card, !item.is_read && s.unread]}>
            <View style={s.row}>
              <Text style={s.title} numberOfLines={1}>{item.title ?? 'FireCall'}</Text>
              <Text style={s.ago}>{timeAgo(item.created_at)}</Text>
            </View>
            {!!item.body && <Text style={s.body}>{item.body}</Text>}
            {!item.is_read && <View style={s.dot} />}
          </Pressable>
        )}
      />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.grayLight, padding: 16 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  count: { fontSize: 13, fontWeight: '700', color: colors.grayMid },
  markAll: { fontSize: 13, fontWeight: '800', color: colors.red },
  empty: { color: colors.grayMid, textAlign: 'center', marginTop: 48 },
  card: { backgroundColor: '#fff', borderRadius: 14, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: colors.border },
  unread: { borderColor: colors.red, borderLeftWidth: 4 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  title: { flex: 1, fontWeight: '900', color: colors.gray },
  ago: { fontSize: 11, color: colors.grayMid },
  body: { color: colors.grayMid, fontSize: 13, marginTop: 2 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.red, marginTop: 8 },
});
