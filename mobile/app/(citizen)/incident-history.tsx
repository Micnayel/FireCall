import { useCallback, useEffect, useState } from 'react';
import { FlatList, View, Text, StyleSheet } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { supabase } from '../../services/supabase';
import StatusStepper from '../../components/StatusStepper';
import { colors } from '../../constants/theme';
type Inc = { id: string; reference_no: string; status: string; address: string; incident_type: string; created_at: string };
const STEP: Record<string, number> = { received: 0, verified: 1, station_assigned: 2, dispatched: 3, on_scene: 4, resolved: 5 };
export default function IncidentHistory() {
  const [rows, setRows] = useState<Inc[]>([]);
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
      ListEmptyComponent={<Text style={{ color: colors.grayMid }}>No reports yet. After you report a fire, its progress is shown here live.</Text>}
      ListFooterComponent={rows.length ? <Text style={{ color: colors.grayMid, fontSize: 12 }}>Responder locations are shown only if BFP authorizes the feature.</Text> : null}
      renderItem={({ item }) => (
        <View style={s.card}>
          <Text style={s.ref}>{item.reference_no}</Text><Text style={{ color: colors.grayMid }}>{item.incident_type} · {item.address}</Text>
          <Text style={{ color: colors.grayMid, marginBottom: 6 }}>{new Date(item.created_at).toLocaleString()}</Text>
          {item.status in STEP ? <StatusStepper current={STEP[item.status]} /> : <Text style={{ fontWeight: '700', color: colors.gray }}>{item.status === 'false_alarm' ? 'Closed: false alarm' : 'Cancelled'}</Text>}
        </View>)} />
  );
}
const s = StyleSheet.create({ card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, gap: 2 }, ref: { fontSize: 18, fontWeight: '900', color: colors.gray } });
