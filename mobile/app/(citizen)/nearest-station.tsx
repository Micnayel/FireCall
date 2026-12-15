import { useState } from 'react';
import { View, Text, Pressable, ScrollView, ActivityIndicator, Linking, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import * as Location from 'expo-location';
import { rankStations, RankResult, Ranked } from '../../services/nearest';
import { colors } from '../../constants/theme';

const LABEL = { available: 'Available', limited: 'Limited', unavailable: 'Unavailable', off_duty: 'Off duty' } as const;
const TONE = { available: colors.ok, limited: colors.warn, unavailable: colors.red, off_duty: colors.grayMid } as const;

export default function Nearest() {
  const router = useRouter();
  const [denied, setDenied] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<RankResult | null>(null);
  const find = async () => {
    setErr(null); setBusy(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') { setDenied(true); return; }
      setDenied(false);
      const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setRes(await rankStations(coords.latitude, coords.longitude));
    } catch { setErr('Could not find stations right now. Check your connection, or call the emergency line.'); }
    finally { setBusy(false); }
  };
  const Card = ({ s }: { s: Ranked }) => (
    <View style={[st.card, s.id === res?.recommended_id && st.rec]}>
      {s.id === res?.recommended_id && <Text style={st.recT}>RECOMMENDED · NEAREST AVAILABLE</Text>}
      <Text style={st.name}>{s.name}</Text><Text style={{ color: colors.grayMid }}>{s.city}</Text>
      <View style={st.row}>
        <Text style={st.big}>{s.eta_min != null ? `${s.eta_min} min` : `~${s.straight_km.toFixed(1)} km`}</Text>
        <Text style={{ color: colors.grayMid }}>{s.road_km != null ? `${s.road_km} km by road` : 'straight-line only'}</Text>
        <Text style={[st.pill, { backgroundColor: TONE[s.status] }]}>{LABEL[s.status]}{s.trucks ? ` · ${s.trucks} truck${s.trucks > 1 ? 's' : ''}` : ''}</Text>
      </View>
      <View style={st.row}>
        <Pressable style={st.btn} onPress={() => router.push(`/station/${s.id}`)}><Text style={st.btnT}>DETAILS</Text></Pressable>
        <Pressable style={[st.btn, !s.phone && { opacity: 0.4 }]} disabled={!s.phone} onPress={() => Linking.openURL(`tel:${s.phone!.replace(/[^0-9+]/g, '')}`)}><Text style={st.btnT}>CALL</Text></Pressable>
      </View>
    </View>);
  return (
    <ScrollView style={{ backgroundColor: colors.grayLight }} contentContainerStyle={{ padding: 16, gap: 12 }}>
      {denied && <Text style={st.warn}>Location permission is off. Enable it in your phone settings, or browse the Station Directory.</Text>}
      <Pressable onPress={find} disabled={busy} style={st.find}><Text style={st.findT}>{busy ? 'Finding…' : res ? 'REFRESH MY LOCATION' : 'FIND NEAREST FIRE STATION'}</Text></Pressable>
      {busy && <ActivityIndicator color={colors.red} />}
      {err && <Text style={st.warn}>{err}</Text>}
      {res?.note && <Text style={st.warn}>{res.note}</Text>}
      {res && !res.road_based && res.stations.length > 0 && <Text style={st.warn}>Road travel time is unavailable right now. Showing straight-line distance.</Text>}
      {res?.stations.map(s => <Card key={s.id} s={s} />)}
      {res && res.stations.length === 0 && <Text style={{ color: colors.grayMid }}>No stations with a known location yet.</Text>}
      {res && <Text style={st.fine}>Estimated times use traffic when available. Actual road conditions may change travel time. Availability is set by BFP dispatchers.</Text>}
    </ScrollView>
  );
}
const st = StyleSheet.create({
  find: { backgroundColor: colors.red, padding: 18, borderRadius: 14, alignItems: 'center' }, findT: { color: '#fff', fontWeight: '900', fontSize: 16 },
  warn: { backgroundColor: '#FFF3C4', color: '#7A5A00', padding: 12, borderRadius: 12 },
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, gap: 6, borderWidth: 1, borderColor: colors.border }, rec: { borderColor: colors.red, borderWidth: 2 },
  recT: { color: colors.red, fontWeight: '900', fontSize: 11 }, name: { fontSize: 17, fontWeight: '800', color: colors.gray },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 4 }, big: { fontSize: 22, fontWeight: '900', color: colors.gray },
  pill: { color: '#fff', fontWeight: '700', fontSize: 12, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, overflow: 'hidden' },
  btn: { flex: 1, borderWidth: 2, borderColor: colors.red, borderRadius: 12, padding: 10, alignItems: 'center' }, btnT: { color: colors.red, fontWeight: '900' },
  fine: { color: colors.grayMid, fontSize: 12 },
});
