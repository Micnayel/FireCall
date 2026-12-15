import { useCallback, useEffect, useState } from 'react';
import { FlatList, View, Text, StyleSheet, RefreshControl, Pressable } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../services/supabase';
import StatusStepper from '../../components/StatusStepper';
import { colors } from '../../constants/theme';
type Inc = { id: string; reference_no: string; status: string; address: string; incident_type: string; created_at: string };
const STEP: Record<string, number> = { received: 0, verified: 1, station_assigned: 2, dispatched: 3, on_scene: 4, resolved: 5 };
const PILL: Record<string, { label: string; bg: string }> = {
  received: { label: 'Received', bg: colors.warn },
  verified: { label: 'Verified', bg: '#0288D1' },
  station_assigned: { label: 'Station assigned', bg: '#5E35B1' },
  dispatched: { label: 'Dispatched', bg: '#1565C0' },
  on_scene: { label: 'On scene', bg: '#E65100' },
  resolved: { label: 'Resolved', bg: colors.ok },
  false_alarm: { label: 'False alarm', bg: colors.grayMid },
  cancelled: { label: 'Cancelled', bg: colors.redDark },
};
function ago(iso: string): string {
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}
export default function IncidentHistory() {
  const router = useRouter();
  const [rows, setRows] = useState<Inc[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    const { data } = await supabase.from('fire_incidents').select('id,reference_no,status,address,incident_type,created_at').order('created_at', { ascending: false });
    setRows((data as Inc[]) ?? []);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => { // live status updates for this reporter (RLS limits rows to their own reports)
    const ch = supabase.channel('my-incidents').on('postgres_changes', { event: '*', schema: 'public', table: 'fire_incidents' }, () => load()).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [load]);
  return (
    <FlatList style={{ backgroundColor: colors.grayLight }} data={rows} keyExtractor={r => r.id} contentContainerStyle={{ padding: 16, gap: 12 }}
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.red} onRefresh={() => { setRefreshing(true); load().finally(() => setRefreshing(false)); }} />}
      ListEmptyComponent={(
        <View style={{ alignItems: 'center', gap: 14, paddingVertical: 48, paddingHorizontal: 24 }}>
          <Ionicons name="document-text-outline" size={48} color={colors.grayMid} />
          <Text style={{ color: colors.grayMid, textAlign: 'center', lineHeight: 20 }}>No reports yet. When you report a fire, its live progress — verified, assigned, dispatched, resolved — appears here.</Text>
          <Pressable onPress={() => router.push('/report-fire')} style={{ backgroundColor: colors.red, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 20 }}>
            <Text style={{ color: '#fff', fontWeight: '900' }}>REPORT A FIRE</Text>
          </Pressable>
        </View>
      )}
      ListFooterComponent={rows.length ? <Text style={{ color: colors.grayMid, fontSize: 12 }}>Responder locations are shown only if BFP authorizes the feature.</Text> : null}
      renderItem={({ item }) => {
        const pill = PILL[item.status] ?? { label: item.status, bg: colors.grayMid };
        return (
          <View style={s.card}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <Text style={s.ref}>{item.reference_no}</Text>
              <Text style={[s.pill, { backgroundColor: pill.bg }]}>{pill.label}</Text>
            </View>
            <Text style={{ color: colors.grayMid }}>{item.incident_type} · {item.address}</Text>
            <Text style={{ color: colors.grayMid, fontSize: 12, marginBottom: 6 }}>{ago(item.created_at)} · {new Date(item.created_at).toLocaleString()}</Text>
            {item.status in STEP ? <StatusStepper current={STEP[item.status]} /> : <Text style={{ fontWeight: '700', color: colors.gray }}>{item.status === 'false_alarm' ? 'Closed: false alarm' : 'Report cancelled'}</Text>}
          </View>
        );
      }} />
  );
}
const s = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, gap: 2, elevation: 2, shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
  ref: { fontSize: 16, fontWeight: '900', color: colors.gray },
  pill: { color: '#fff', fontSize: 11, fontWeight: '800', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, overflow: 'hidden' },
});
