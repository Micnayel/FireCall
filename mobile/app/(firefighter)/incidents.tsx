import { useCallback, useEffect, useState } from 'react';
import { FlatList, View, Text, Pressable, RefreshControl, StyleSheet } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { fetchAssignments, ACTIVE, Assignment, AssignmentStatus } from '../../services/assignments';
import { supabase } from '../../services/supabase';
import { colors } from '../../constants/theme';

const LABEL: Record<AssignmentStatus, string> = {
  pending: 'Awaiting response', accepted: 'Accepted', declined: 'Declined',
  en_route: 'En route', on_scene: 'On scene', completed: 'Completed',
};
const TONE: Record<AssignmentStatus, string> = {
  pending: colors.warn, accepted: colors.red, declined: colors.grayMid,
  en_route: colors.red, on_scene: colors.redDark, completed: colors.ok,
};

export default function Incidents() {
  const router = useRouter();
  const [rows, setRows] = useState<Assignment[]>([]);
  const [tab, setTab] = useState<'active' | 'closed'>('active');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setErr(null); setRows(await fetchAssignments()); } catch (e) { setErr((e as Error).message); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  useEffect(() => {
    const ch = supabase.channel('my-assignments')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'incident_assignments' }, () => load())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'fire_incidents' }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [load]);

  const shown = rows.filter(r => (tab === 'active' ? ACTIVE.includes(r.assignment_status) : !ACTIVE.includes(r.assignment_status)));

  return (
    <View style={s.page}>
      <View style={s.tabs}>
        {(['active', 'closed'] as const).map(t => (
          <Pressable key={t} onPress={() => setTab(t)} style={[s.tab, tab === t && s.tabOn]}>
            <Text style={[s.tabT, tab === t && s.tabTOn]}>{t === 'active' ? `ACTIVE (${rows.filter(r => ACTIVE.includes(r.assignment_status)).length})` : 'CLOSED'}</Text>
          </Pressable>))}
      </View>
      {err && <Text style={s.err}>{err}</Text>}
      <FlatList data={shown} keyExtractor={r => r.assignment_id} contentContainerStyle={{ padding: 16, gap: 12 }}
        refreshControl={<RefreshControl refreshing={busy} tintColor={colors.red} onRefresh={async () => { setBusy(true); await load(); setBusy(false); }} />}
        ListEmptyComponent={<Text style={s.muted}>{tab === 'active' ? 'No active incidents. Dispatched fires appear here in real time.' : 'No closed incidents yet.'}</Text>}
        renderItem={({ item }) => (
          <Pressable style={s.card} onPress={() => router.push(`/incident-details?id=${item.assignment_id}`)}>
            <View style={s.rowBetween}>
              <Text style={s.ref}>{item.reference_no}</Text>
              <Text style={[s.pill, { backgroundColor: TONE[item.assignment_status] }]}>{LABEL[item.assignment_status]}</Text>
            </View>
            <Text style={s.type}>{item.incident_type}</Text>
            <Text style={s.muted}>{item.address}</Text>
            <Text style={s.time}>{new Date(item.reported_at).toLocaleString()}</Text>
          </Pressable>)}
      />
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.grayLight },
  tabs: { flexDirection: 'row', gap: 8, padding: 16, paddingBottom: 0 },
  tab: { flex: 1, padding: 10, borderRadius: 12, backgroundColor: '#fff', alignItems: 'center', borderWidth: 1, borderColor: colors.border },
  tabOn: { backgroundColor: colors.red, borderColor: colors.red },
  tabT: { fontWeight: '800', color: colors.grayMid, fontSize: 12 }, tabTOn: { color: '#fff' },
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, gap: 3 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  ref: { fontSize: 16, fontWeight: '900', color: colors.gray },
  type: { color: colors.gray, fontWeight: '700', textTransform: 'capitalize' },
  muted: { color: colors.grayMid }, time: { color: colors.grayMid, fontSize: 12, marginTop: 4 },
  pill: { color: '#fff', fontWeight: '800', fontSize: 11, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  err: { backgroundColor: '#FDECEA', color: colors.redDark, padding: 12, margin: 16, borderRadius: 12 },
});
