import { useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import * as Location from 'expo-location';
import { colors } from '../../constants/theme';
export default function Nearest() {
  const [perm, setPerm] = useState<'unknown' | 'granted' | 'denied'>('unknown');
  const [coords, setCoords] = useState<Location.LocationObjectCoords | null>(null);
  const enable = async () => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return setPerm('denied');
    setPerm('granted'); setCoords((await Location.getCurrentPositionAsync({})).coords);
  };
  return (
    <View style={{ flex: 1, padding: 16, gap: 14, backgroundColor: colors.grayLight }}>
      {perm === 'denied' && <View style={s.warn}><Text style={s.warnT}>Location permission is off. Enable it in your phone settings to find nearby stations, or browse the Station Directory.</Text></View>}
      {perm !== 'granted' && <Pressable onPress={enable} style={s.btn}><Text style={s.btnT}>Use my location</Text></Pressable>}
      {coords && <Text style={{ color: colors.gray }}>Your position: {coords.latitude.toFixed(5)}, {coords.longitude.toFixed(5)}</Text>}
      <View style={s.empty}><Text style={{ color: colors.grayMid, textAlign: 'center' }}>Ranked stations (road time, trucks and personnel available) will appear here once Phase 5 is connected. Times are estimates; actual road conditions may vary.</Text></View>
    </View>
  );
}
const s = StyleSheet.create({
  warn: { backgroundColor: '#FFF3C4', padding: 14, borderRadius: 12 }, warnT: { color: '#7A5A00' },
  btn: { backgroundColor: colors.red, padding: 16, borderRadius: 14, alignItems: 'center' }, btnT: { color: '#fff', fontWeight: '800', fontSize: 16 },
  empty: { flex: 1, justifyContent: 'center', padding: 24, borderRadius: 16, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border },
});
