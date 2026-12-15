import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, View, Text, Pressable, Linking, ActivityIndicator, StyleSheet } from 'react-native';
import { useFocusEffect, useLocalSearchParams, Stack } from 'expo-router';
import * as Location from 'expo-location';
import { fetchAssignments, locationSharingEnabled, shareLocation, Assignment } from '../../services/assignments';
import { haversineKm } from '../../services/stations';
import { colors } from '../../constants/theme';

export default function RoutingAssistance() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [a, setA] = useState<Assignment | null | undefined>(undefined);
  const [perm, setPerm] = useState<'unknown' | 'granted' | 'denied'>('unknown');
  const [km, setKm] = useState<number | null>(null);
  const [sharing, setSharing] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => { fetchAssignments().then(l => setA(l.find(r => r.assignment_id === id) ?? null)); locationSharingEnabled().then(setCanShare); }, [id]);

  const pushLocation = useCallback(async () => {
    if (!a) return;
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') { setPerm('denied'); setSharing(false); return; }
      setPerm('granted');
      const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      if (a.lat != null && a.lng != null) setKm(haversineKm({ lat: coords.latitude, lng: coords.longitude }, { lat: a.lat, lng: a.lng }));
      await shareLocation(a.assignment_id, coords.latitude, coords.longitude);
    } catch (e) { setMsg((e as Error).message); setSharing(false); }
  }, [a]);

  useEffect(() => { // stop broadcasting as soon as the screen loses focus
    if (!sharing) { if (timer.current) clearInterval(timer.current); timer.current = null; return; }
    pushLocation();
    timer.current = setInterval(pushLocation, 30000);
    return () => { if (timer.current) clearInterval(timer.current); timer.current = null; };
  }, [sharing, pushLocation]);
  useFocusEffect(useCallback(() => () => { setSharing(false); }, []));

  if (a === undefined) return <ActivityIndicator color={colors.red} style={{ marginTop: 60 }} />;
  if (!a) return <Text style={{ padding: 24, color: colors.grayMid }}>Incident not found.</Text>;
  const has = a.lat != null && a.lng != null;

  return (
    <ScrollView style={{ backgroundColor: colors.grayLight }} contentContainerStyle={{ padding: 16, gap: 12 }}>
      <Stack.Screen options={{ headerShown: true, title: 'Routing assistance', headerStyle: { backgroundColor: colors.gray }, headerTintColor: '#fff' }} />
      <View style={s.card}>
        <Text style={s.ref}>{a.reference_no}</Text>
        <Text style={s.type}>{a.incident_type}</Text>
        <Text style={s.muted}>{a.address}</Text>
        <Text style={[s.big, { marginTop: 8 }]}>{km != null ? `${km.toFixed(1)} km` : '— km'}</Text>
        <Text style={s.muted}>Straight-line distance from your position. Road distance and traffic ETA arrive in Phase 8.</Text>
        {perm === 'denied' && <Text style={s.warn}>Location permission denied — turn it on in Settings to see distance and share your position.</Text>}
        {msg && <Text style={s.err}>{msg}</Text>}
      </View>

      <Pressable style={[s.btn, s.primary, !has && { opacity: 0.4 }]} disabled={!has}
        onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${a.lat},${a.lng}&travelmode=driving`)}>
        <Text style={s.primaryT}>NAVIGATE IN GOOGLE MAPS</Text>
      </Pressable>
      <Pressable style={s.btn} onPress={() => Linking.openURL(`tel:${a.reporter_phone.replace(/[^0-9+]/g, '')}`)}>
        <Text style={s.btnT}>CALL REPORTER</Text>
      </Pressable>

      <View style={s.card}>
        <Text style={s.label}>Responder location</Text>
        {!canShare ? <Text style={s.muted}>BFP has not enabled live responder location sharing for this deployment.</Text> : (
          <>
            <Text style={s.muted}>When on, your position is sent to dispatch every 30 seconds until you leave this screen.</Text>
            <Pressable style={[s.btn, sharing && { backgroundColor: colors.red, borderColor: colors.red }, { marginTop: 10 }]} onPress={() => { setMsg(null); setSharing(v => !v); }}>
              <Text style={[s.btnT, sharing && { color: '#fff' }]}>{sharing ? 'STOP SHARING' : 'START SHARING MY POSITION'}</Text>
            </Pressable>
          </>)}
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, gap: 2 },
  ref: { fontSize: 18, fontWeight: '900', color: colors.gray },
  type: { color: colors.gray, fontWeight: '700', textTransform: 'capitalize' },
  muted: { color: colors.grayMid },
  big: { fontSize: 34, fontWeight: '900', color: colors.gray },
  label: { fontSize: 12, color: colors.grayMid, textTransform: 'uppercase', fontWeight: '800', marginBottom: 4 },
  btn: { backgroundColor: '#fff', borderWidth: 2, borderColor: colors.red, padding: 16, borderRadius: 14, alignItems: 'center' },
  primary: { backgroundColor: colors.gray, borderColor: colors.gray }, primaryT: { color: '#fff', fontWeight: '900' }, btnT: { color: colors.red, fontWeight: '900' },
  warn: { backgroundColor: '#FFF3C4', color: '#7A5A00', padding: 10, borderRadius: 10, marginTop: 8 },
  err: { backgroundColor: '#FDECEA', color: colors.redDark, padding: 10, borderRadius: 10, marginTop: 8 },
});
