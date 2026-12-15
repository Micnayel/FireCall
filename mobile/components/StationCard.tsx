import { Text, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../constants/theme';
import type { Station } from '../services/stations';
export default function StationCard({ station, km, onPress }: { station: Station; km?: number | null; onPress?: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${station.official_name}, ${station.city}`}
      style={({ pressed }) => [s.card, pressed && { opacity: 0.75 }]}
    >
      <View style={{ flex: 1 }}>
        <View style={s.nameRow}>
          <Text style={s.name}>{station.official_name}</Text>
          {station.is_verified && <Ionicons name="checkmark-circle" size={16} color={colors.ok} />}
        </View>
        <Text style={s.meta}>{station.city} · {station.province}{km != null ? `  ·  ~${km.toFixed(1)} km` : ''}</Text>
        {!station.is_active && <Text style={[s.badge, { backgroundColor: '#eee', color: colors.gray }]}>NOT OPERATIONAL</Text>}
        {!station.is_verified && <Text style={s.badge}>UNVERIFIED · details pending</Text>}
      </View>
      <Ionicons name="chevron-forward" size={20} color={colors.grayMid} />
    </Pressable>
  );
}
const s = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 14, padding: 16, borderWidth: 1, borderColor: colors.border, gap: 4, flexDirection: 'row', alignItems: 'center', elevation: 2, shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { fontSize: 16, fontWeight: '700', color: colors.gray }, meta: { color: colors.grayMid },
  badge: { alignSelf: 'flex-start', marginTop: 6, fontSize: 11, fontWeight: '700', color: '#7A5A00', backgroundColor: '#FFF3C4', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
});
