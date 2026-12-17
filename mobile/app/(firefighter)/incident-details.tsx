import { useCallback, useState } from 'react';
import { ScrollView, View, Text, Pressable, Linking, ActivityIndicator, TextInput, StyleSheet } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter, Stack } from 'expo-router';
import FireMap from '../../components/FireMap';
import { fetchAssignments, fetchHistory, respond, Assignment, AssignmentStatus, HistoryRow } from '../../services/assignments';
import { colors } from '../../constants/theme';

const ACTIONS: Partial<Record<AssignmentStatus, { to: AssignmentStatus; label: string }[]>> = {
  pending: [{ to: 'accepted', label: 'ACCEPT ASSIGNMENT' }, { to: 'declined', label: 'DECLINE' }],
  accepted: [{ to: 'en_route', label: 'EN ROUTE' }],
  en_route: [{ to: 'on_scene', label: "WE'RE ON SCENE" }],
  on_scene: [{ to: 'completed', label: 'MARK RESOLVED' }],
};

export default function IncidentDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [a, setA] = useState<Assignment | null | undefined>(undefined);
  const [hist, setHist] = useState<HistoryRow[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [is3d, setIs3d] = useState(false);

  const load = useCallback(async () => {
    try {
      setErr(null);
      const list = await fetchAssignments();
      const found = list.find(r => r.assignment_id === id) ?? null;
      setA(found);
      if (found) setHist(await fetchHistory(found.incident_id));
    } catch (e) { setErr((e as Error).message); }
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const act = async (to: AssignmentStatus) => {
    if (!a) return;
    setBusy(true); setErr(null);
    try { await respond(a.assignment_id, to, to === 'completed' ? note.trim() || null : null); setNote(''); await load(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  if (a === undefined) return <ActivityIndicator color={colors.red} style={{ marginTop: 60 }} />;
  if (!a) return <Text style={{ padding: 24, color: colors.grayMid }}>This incident is no longer assigned to your station.</Text>;

  const has = a.lat != null && a.lng != null;
  const actions = ACTIONS[a.assignment_status] ?? [];

  return (
    <ScrollView style={{ backgroundColor: colors.grayLight }} contentContainerStyle={{ padding: 16, gap: 12 }}>
      <Stack.Screen options={{ headerShown: true, title: a.reference_no, headerStyle: { backgroundColor: colors.gray }, headerTintColor: '#fff' }} />
      {err && <Text style={s.err}>{err}</Text>}

      {has ? (
        <View style={{ position: 'relative' }}>
          <FireMap
            style={s.map}
            center={{ lat: a.lat!, lng: a.lng! }}
            zoom={is3d ? 16 : 14}
            pitch={is3d ? 55 : 0}
            buildings={is3d}
            markers={[{ id: 'incident', point: { lat: a.lat!, lng: a.lng! } }]}
          />
          <Pressable accessibilityRole="button" accessibilityLabel="Toggle 3D buildings view" onPress={() => setIs3d(v => !v)}
            style={[s.toggle3d, is3d && { backgroundColor: colors.red }]}>
            <Text style={[s.toggle3dT, is3d && { color: '#fff' }]}>{is3d ? '3D ON' : '3D VIEW'}</Text>
          </Pressable>
        </View>) : <Text style={s.warn}>This report has no map pin.</Text>}

      <View style={s.card}>
        <Text style={s.type}>{a.incident_type}</Text>
        <Text style={s.muted}>{a.address}</Text>
        <Text style={[s.muted, { marginTop: 6 }]}>{a.description}</Text>
        <Text style={s.time}>Reported {new Date(a.reported_at).toLocaleString()}</Text>
      </View>

      <View style={s.card}>
        <Text style={s.label}>Reporter</Text>
        <Text style={s.value}>{a.reporter_name}</Text>
        <Pressable onPress={() => Linking.openURL(`tel:${a.reporter_phone.replace(/[^0-9+]/g, '')}`)}>
          <Text style={s.call}>CALL {a.reporter_phone}</Text>
        </Pressable>
      </View>

      <Pressable style={s.routeBtn} onPress={() => router.push(`/routing-assistance?id=${a.assignment_id}`)}>
        <Text style={s.routeT}>ROUTING ASSISTANCE</Text>
      </Pressable>

      {actions.length > 0 && (
        <View style={s.card}>
          <Text style={s.label}>Update status</Text>
          {a.assignment_status === 'on_scene' && (
            <TextInput value={note} onChangeText={setNote} placeholder="Note (optional): what did you find?" placeholderTextColor={colors.grayMid}
              style={s.input} multiline maxLength={300} />
          )}
          <View style={{ gap: 8, marginTop: 8 }}>
            {actions.map(x => (
              <Pressable key={x.to} disabled={busy} onPress={() => act(x.to)}
                style={[s.btn, x.to === 'declined' && { borderColor: colors.grayMid }, busy && { opacity: 0.5 }]}>
                <Text style={[s.btnT, x.to === 'declined' && { color: colors.grayMid }]}>{x.label}</Text>
              </Pressable>))}
          </View>
        </View>)}

      {hist.length > 0 && (
        <View style={s.card}>
          <Text style={s.label}>Timeline</Text>
          {hist.map((h, i) => (
            <View key={i} style={s.hRow}>
              <View style={s.dot} />
              <View style={{ flex: 1 }}>
                <Text style={s.hStatus}>{h.status.replace(/_/g, ' ')}</Text>
                <Text style={s.time}>{new Date(h.created_at).toLocaleString()}{h.note ? ` · ${h.note}` : ''}</Text>
              </View>
            </View>))}
        </View>)}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  map: { height: 240, borderRadius: 16 },
  toggle3d: { position: 'absolute', top: 10, left: 10, backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, elevation: 3 },
  toggle3dT: { color: colors.red, fontWeight: '900', fontSize: 12 },
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, gap: 2 },
  label: { fontSize: 12, color: colors.grayMid, textTransform: 'uppercase', fontWeight: '800', marginBottom: 4 },
  value: { color: colors.gray, fontWeight: '700', fontSize: 16 },
  type: { fontSize: 18, fontWeight: '900', color: colors.gray, textTransform: 'capitalize' },
  muted: { color: colors.grayMid }, time: { color: colors.grayMid, fontSize: 12, marginTop: 4 },
  call: { color: colors.red, fontWeight: '900', marginTop: 6 },
  routeBtn: { backgroundColor: colors.gray, padding: 16, borderRadius: 14, alignItems: 'center' },
  routeT: { color: '#fff', fontWeight: '900' },
  btn: { borderWidth: 2, borderColor: colors.red, padding: 16, borderRadius: 14, alignItems: 'center' },
  btnT: { color: colors.red, fontWeight: '900' },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, minHeight: 64, color: colors.gray, textAlignVertical: 'top' },
  hRow: { flexDirection: 'row', gap: 10, paddingVertical: 6 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.red, marginTop: 5 },
  hStatus: { color: colors.gray, fontWeight: '700', textTransform: 'capitalize' },
  warn: { backgroundColor: '#FFF3C4', color: '#7A5A00', padding: 12, borderRadius: 12 },
  err: { backgroundColor: '#FDECEA', color: colors.redDark, padding: 12, borderRadius: 12 },
});
