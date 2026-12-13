import { useEffect, useState } from 'react';
import { ScrollView, View, Text, Pressable, Linking, ActivityIndicator, StyleSheet } from 'react-native';
import { useLocalSearchParams, Stack } from 'expo-router';
import MapView, { Marker } from 'react-native-maps';
import { fetchStation, haversineKm, Station } from '../../../services/stations';
import { useUserLocation } from '../../../hooks/useUserLocation';
import { colors } from '../../../constants/theme';

const Row = ({ k, v }: { k: string; v?: string | null }) => (<View style={s.row}><Text style={s.k}>{k}</Text><Text style={s.v}>{v || 'Not yet provided'}</Text></View>);
const Btn = ({ label, onPress, disabled, primary }: { label: string; onPress: () => void; disabled?: boolean; primary?: boolean }) => (
  <Pressable onPress={onPress} disabled={disabled} style={[s.btn, primary && { backgroundColor: colors.red }, disabled && { opacity: 0.4 }]}>
    <Text style={[s.btnT, primary && { color: '#fff' }]}>{label}</Text></Pressable>);

export default function StationDetails() {
  const { id } = useLocalSearchParams<{ id: string }>(); const me = useUserLocation();
  const [st, setSt] = useState<Station | null | undefined>(undefined);
  useEffect(() => { fetchStation(id).then(setSt); }, [id]);
  if (st === undefined) return <ActivityIndicator color={colors.red} style={{ marginTop: 60 }} />;
  if (!st) return <Text style={{ padding: 24 }}>Station not found.</Text>;
  const has = st.lat != null && st.lng != null;
  const km = me && has ? haversineKm(me, { lat: st.lat!, lng: st.lng! }) : null;
  return (
    <ScrollView style={{ backgroundColor: colors.grayLight }} contentContainerStyle={{ padding: 16, gap: 12 }}>
      <Stack.Screen options={{ headerShown: true, title: st.official_name, headerStyle: { backgroundColor: colors.gray }, headerTintColor: '#fff' }} />
      {!st.is_verified && <Text style={s.warn}>This station's details have not been verified yet. Confirm the number before relying on it.</Text>}
      {has ? (
        <MapView style={s.map} initialRegion={{ latitude: st.lat!, longitude: st.lng!, latitudeDelta: 0.02, longitudeDelta: 0.02 }}>
          <Marker coordinate={{ latitude: st.lat!, longitude: st.lng! }} title={st.official_name} pinColor={colors.red} />
        </MapView>) : <Text style={s.warn}>Location not yet available for this station.</Text>}
      <View style={s.card}>
        <Row k="Station" v={st.official_name} /><Row k="Type" v={st.type === 'main' ? 'Main station' : 'Substation'} />
        <Row k="Province" v={st.province} /><Row k="City / Municipality" v={st.city} /><Row k="Barangay" v={st.barangay} />
        <Row k="Address" v={st.address === 'ADDRESS PENDING' ? null : st.address} /><Row k="Contact" v={st.phone} />
        <Row k="GPS" v={has ? `${st.lat!.toFixed(5)}, ${st.lng!.toFixed(5)}` : null} />
        <Row k="Status" v={st.is_active ? 'Operational' : 'Not operational'} />
        <Row k="Distance" v={km != null ? `~${km.toFixed(1)} km straight-line (road distance on Nearest Station)` : 'Enable location to see distance'} />
      </View>
      <Btn primary label="CALL STATION" disabled={!st.phone} onPress={() => Linking.openURL(`tel:${st.phone!.replace(/[^0-9+]/g, '')}`)} />
      <Btn label="VIEW LOCATION" disabled={!has} onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${st.lat},${st.lng}`)} />
      <Btn label="GET DIRECTIONS" disabled={!has} onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${st.lat},${st.lng}&travelmode=driving`)} />
    </ScrollView>
  );
}
const s = StyleSheet.create({
  map: { height: 200, borderRadius: 16 }, card: { backgroundColor: '#fff', borderRadius: 16, padding: 8 },
  row: { flexDirection: 'row', paddingVertical: 8, paddingHorizontal: 8, gap: 12 }, k: { width: 120, color: colors.grayMid }, v: { flex: 1, color: colors.gray, fontWeight: '600' },
  warn: { backgroundColor: '#FFF3C4', color: '#7A5A00', padding: 12, borderRadius: 12 },
  btn: { backgroundColor: '#fff', borderWidth: 2, borderColor: colors.red, padding: 16, borderRadius: 14, alignItems: 'center' }, btnT: { color: colors.red, fontWeight: '900', fontSize: 16 },
});
