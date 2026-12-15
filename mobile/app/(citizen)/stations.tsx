import { useEffect, useMemo, useState } from 'react';
import { View, TextInput, FlatList, ScrollView, Pressable, Text, ActivityIndicator, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import StationCard from '../../components/StationCard';
import { fetchStations, haversineKm, Station } from '../../services/stations';
import { useUserLocation } from '../../hooks/useUserLocation';
import { colors } from '../../constants/theme';

const Chips = ({ items, value, onChange }: { items: string[]; value: string; onChange: (v: string) => void }) => (
  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
    {items.map(p => (<Pressable key={p} onPress={() => onChange(p)} style={[s.chip, value === p && s.chipOn]}><Text style={[s.chipT, value === p && { color: '#fff' }]}>{p}</Text></Pressable>))}
  </ScrollView>);

export default function Stations() {
  const router = useRouter(); const me = useUserLocation();
  const [all, setAll] = useState<Station[]>([]); const [loading, setLoading] = useState(true); const [err, setErr] = useState(false);
  const [q, setQ] = useState(''); const [prov, setProv] = useState('All'); const [city, setCity] = useState('All');
  const load = () => { setLoading(true); setErr(false); fetchStations().then(setAll).catch(() => setErr(true)).finally(() => setLoading(false)); };
  useEffect(load, []);
  const provinces = useMemo(() => ['All', ...Array.from(new Set(all.map(x => x.province)))], [all]);
  const cities = useMemo(() => ['All', ...Array.from(new Set(all.filter(x => prov === 'All' || x.province === prov).map(x => x.city)))], [all, prov]);
  const data = useMemo(() => all.filter(x => (prov === 'All' || x.province === prov) && (city === 'All' || x.city === city)
    && `${x.official_name} ${x.city} ${x.barangay ?? ''} ${x.address}`.toLowerCase().includes(q.toLowerCase())), [all, q, prov, city]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.grayLight }}>
      <View style={{ padding: 16, gap: 10 }}>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <TextInput placeholder="Search station, city or barangay" value={q} onChangeText={setQ} style={[s.input, { flex: 1 }]} returnKeyType="search" />
          {q.length > 0 && (
            <Pressable onPress={() => setQ('')} accessibilityRole="button" accessibilityLabel="Clear search"
              style={{ backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12 }}>
              <Text style={{ color: colors.red, fontWeight: '900' }}>✕</Text>
            </Pressable>
          )}
        </View>
        <Chips items={provinces} value={prov} onChange={v => { setProv(v); setCity('All'); }} />
        <Chips items={cities} value={city} onChange={setCity} />
        {!loading && !err && <Text style={{ color: colors.grayMid, fontSize: 12 }}>{data.length} station{data.length === 1 ? '' : 's'} found</Text>}
      </View>
      {loading ? <ActivityIndicator color={colors.red} style={{ marginTop: 40 }} /> : err ? (
        <Pressable onPress={load}><Text style={{ textAlign: 'center', color: colors.red }}>Could not load stations. Tap to retry.</Text></Pressable>
      ) : (
        <FlatList data={data} keyExtractor={i => i.id} contentContainerStyle={{ padding: 16, paddingTop: 0, gap: 10 }}
          renderItem={({ item }) => <StationCard station={item} onPress={() => router.push(`/station/${item.id}`)}
            km={me && item.lat != null && item.lng != null ? haversineKm(me, { lat: item.lat, lng: item.lng }) : null} />}
          ListEmptyComponent={(
            <View style={{ alignItems: 'center', gap: 12, paddingVertical: 32 }}>
              <Text style={{ color: colors.grayMid, textAlign: 'center' }}>No stations match your search.{'\n'}Try a different name or clear the filters.</Text>
              <Pressable onPress={() => { setQ(''); setProv('All'); setCity('All'); }}
                style={{ borderWidth: 2, borderColor: colors.red, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 18 }}>
                <Text style={{ color: colors.red, fontWeight: '900' }}>RESET FILTERS</Text>
              </Pressable>
            </View>
          )} />
      )}
    </View>
  );
}
const s = StyleSheet.create({
  input: { backgroundColor: '#fff', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: colors.border },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border },
  chipOn: { backgroundColor: colors.red, borderColor: colors.red }, chipT: { color: colors.gray, fontWeight: '600' },
});
