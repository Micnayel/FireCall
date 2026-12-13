import { Text, Pressable, StyleSheet } from 'react-native';
import { colors } from '../constants/theme';
import type { Station } from '../services/stations';
export default function StationCard({ station, km, onPress }: { station: Station; km?: number | null; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} style={s.card}>
      <Text style={s.name}>{station.official_name}</Text>
      <Text style={s.meta}>{station.city} · {station.province}{km != null ? `  ·  ~${km.toFixed(1)} km straight-line` : ''}</Text>
      {!station.is_active && <Text style={[s.badge, { backgroundColor: '#eee', color: colors.gray }]}>NOT OPERATIONAL</Text>}
      {!station.is_verified && <Text style={s.badge}>UNVERIFIED · details pending</Text>}
    </Pressable>
  );
}
const s = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 14, padding: 16, borderWidth: 1, borderColor: colors.border, gap: 4 },
  name: { fontSize: 16, fontWeight: '700', color: colors.gray }, meta: { color: colors.grayMid },
  badge: { alignSelf: 'flex-start', marginTop: 6, fontSize: 11, fontWeight: '700', color: '#7A5A00', backgroundColor: '#FFF3C4', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
});
