import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, View, Text, Pressable, Linking, ActivityIndicator, StyleSheet } from 'react-native';
import { useFocusEffect, useLocalSearchParams, Stack } from 'expo-router';
import FireMap from '../../components/FireMap';
import * as Location from 'expo-location';
import { fetchAssignments, locationSharingEnabled, shareLocation, Assignment } from '../../services/assignments';
import { fetchRoute, decodePolyline, RouteResult } from '../../services/routing';
import { haversineKm } from '../../services/stations';
import { colors } from '../../constants/theme';

export default function RoutingAssistance() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [a, setA] = useState<Assignment | null | undefined>(undefined);
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [picked, setPicked] = useState(0);
  const [me, setMe] = useState<{ lat: number; lng: number } | null>(null);
  const [km, setKm] = useState<number | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [perm, setPerm] = useState<'unknown' | 'granted' | 'denied'>('unknown');
  const [sharing, setSharing] = useState(false);
  const [is3d, setIs3d] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadRoute = useCallback(async (assignment: Assignment, here?: { lat: number; lng: number }) => {
    setLoadingRoute(true);
    try { const r = await fetchRoute(assignment, here); setRoute(r); setPicked(0); }
    catch (e) { setMsg((e as Error).message); setRoute({ road_based: false, routes: [], destination: null, origin: null, straight_km: null, note: 'Routing service is not available yet. Use the map buttons below.' }); }
    finally { setLoadingRoute(false); }
  }, []);

  useEffect(() => {
    (async () => {
      const list = await fetchAssignments();
      const found = list.find(r => r.assignment_id === id) ?? null;
      setA(found);
      setCanShare(await locationSharingEnabled());
      if (found) {
        try {
          const { status } = await Location.requestForegroundPermissionsAsync();
          if (status !== 'granted') { setPerm('denied'); return loadRoute(found); }
          setPerm('granted');
          const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
          const here = { lat: coords.latitude, lng: coords.longitude };
          setMe(here);
          if (found.lat != null && found.lng != null) setKm(haversineKm(here, { lat: found.lat, lng: found.lng }));
          await loadRoute(found, here);
        } catch { await loadRoute(found); }
      }
    })();
  }, [id, loadRoute]);

  const pushLocation = useCallback(async () => {
    if (!a) return;
    try {
      const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setMe({ lat: coords.latitude, lng: coords.longitude });
      await shareLocation(a.assignment_id, coords.latitude, coords.longitude);
    } catch (e) { setMsg((e as Error).message); setSharing(false); }
  }, [a]);

  useEffect(() => { // stop broadcasting when the screen loses focus
    if (!sharing) { if (timer.current) clearInterval(timer.current); timer.current = null; return; }
    pushLocation();
    timer.current = setInterval(pushLocation, 30000);
    return () => { if (timer.current) clearInterval(timer.current); timer.current = null; };
  }, [sharing, pushLocation]);
  useFocusEffect(useCallback(() => () => { setSharing(false); }, []));

  if (a === undefined) return <ActivityIndicator color={colors.red} style={{ marginTop: 60 }} />;
  if (!a) return <Text style={{ padding: 24, color: colors.grayMid }}>Incident not found.</Text>;

  const has = a.lat != null && a.lng != null;
  const best = route?.routes[picked] ?? null;
  const line = best?.polyline ? decodePolyline(best.polyline).map((p) => ({ lat: p.latitude, lng: p.longitude })) : [];
  const incidentPt = has ? { lat: a.lat!, lng: a.lng! } : null;
  const fit = line.length > 1 ? line : me && incidentPt ? [me, incidentPt] : incidentPt ? [incidentPt] : null;
  const center = me && incidentPt
    ? { lat: (me.lat + incidentPt.lat) / 2, lng: (me.lng + incidentPt.lng) / 2 }
    : incidentPt;

  return (
    <ScrollView style={{ backgroundColor: colors.grayLight }} contentContainerStyle={{ padding: 16, gap: 12 }}>
      <Stack.Screen options={{ headerShown: true, title: 'Routing assistance', headerStyle: { backgroundColor: colors.gray }, headerTintColor: '#fff' }} />

      {center && (
        <View style={{ position: 'relative' }}>
          <FireMap
            style={s.map}
            center={center}
            zoom={is3d ? 16 : 14}
            pitch={is3d ? 55 : 0}
            buildings={is3d}
            fit={is3d ? null : fit}
            line={line.length > 1 ? line : null}
            markers={[
              ...(me ? [{ id: 'me', point: me, color: '#1E88E5' }] : []),
              ...(incidentPt ? [{ id: 'incident', point: incidentPt, color: colors.red }] : []),
            ]}
          />
          <Pressable accessibilityRole="button" accessibilityLabel="Toggle 3D buildings view" onPress={() => setIs3d(v => !v)}
            style={[s.toggle3d, is3d && { backgroundColor: colors.red }]}>
            <Text style={[s.toggle3dT, is3d && { color: '#fff' }]}>{is3d ? '3D ON' : '3D VIEW'}</Text>
          </Pressable>
        </View>)}

      <View style={s.card}>
        <Text style={s.ref}>{a.reference_no}</Text>
        <Text style={s.type}>{a.incident_type}</Text>
        <Text style={s.muted}>{a.address}</Text>
        {loadingRoute ? <ActivityIndicator color={colors.red} style={{ marginTop: 10 }} /> : best ? (
          <>
            <Text style={s.big}>{best.eta_min} min</Text>
            <Text style={s.muted}>{best.km} km by road · traffic-aware · {best.label}</Text>
          </>
        ) : (
          <Text style={[s.big, { marginTop: 8 }]}>{km != null ? `${km.toFixed(1)} km` : route?.straight_km != null ? `${route.straight_km} km` : '— km'}</Text>
        )}
        {(route?.note || (route && !route.road_based)) && <Text style={s.note}>{route?.note ?? 'Straight-line distance only.'}</Text>}
        {perm === 'denied' && <Text style={s.warn}>Location permission denied — showing the station-to-incident route instead of yours.</Text>}
        {msg && <Text style={s.err}>{msg}</Text>}
      </View>

      {route && route.routes.length > 1 && (
        <View style={s.card}>
          <Text style={s.label}>Route options</Text>
          {route.routes.map((r, i) => (
            <Pressable key={r.index} onPress={() => setPicked(i)} style={[s.option, i === picked && s.optionOn]}>
              <View style={{ flex: 1 }}>
                <Text style={[s.optEta, i === picked && { color: '#fff' }]}>{r.eta_min} min</Text>
                <Text style={[s.muted, i === picked && { color: '#fff' }]}>{r.km} km · {r.label}</Text>
              </View>
              {i === picked && <Text style={{ color: '#fff', fontWeight: '900' }}>SELECTED</Text>}
            </Pressable>))}
        </View>)}

      <Pressable style={[s.btn, s.primary, !has && { opacity: 0.4 }]} disabled={!has}
        onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${a.lat},${a.lng}&travelmode=driving`)}>
        <Text style={s.primaryT}>START NAVIGATION</Text>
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
  map: { height: 300, borderRadius: 16 },
  toggle3d: { position: 'absolute', top: 10, left: 10, backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, elevation: 3 },
  toggle3dT: { color: colors.red, fontWeight: '900', fontSize: 12 },
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, gap: 2 },
  ref: { fontSize: 18, fontWeight: '900', color: colors.gray },
  type: { color: colors.gray, fontWeight: '700', textTransform: 'capitalize' },
  muted: { color: colors.grayMid },
  big: { fontSize: 34, fontWeight: '900', color: colors.gray },
  label: { fontSize: 12, color: colors.grayMid, textTransform: 'uppercase', fontWeight: '800', marginBottom: 4 },
  note: { color: colors.grayMid, fontSize: 12, marginTop: 6 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, marginTop: 8 },
  optionOn: { backgroundColor: colors.red, borderColor: colors.red },
  optEta: { fontWeight: '900', color: colors.gray, fontSize: 16 },
  btn: { backgroundColor: '#fff', borderWidth: 2, borderColor: colors.red, padding: 16, borderRadius: 14, alignItems: 'center' },
  primary: { backgroundColor: colors.gray, borderColor: colors.gray }, primaryT: { color: '#fff', fontWeight: '900' }, btnT: { color: colors.red, fontWeight: '900' },
  warn: { backgroundColor: '#FFF3C4', color: '#7A5A00', padding: 10, borderRadius: 10, marginTop: 8 },
  err: { backgroundColor: '#FDECEA', color: colors.redDark, padding: 10, borderRadius: 10, marginTop: 8 },
});
