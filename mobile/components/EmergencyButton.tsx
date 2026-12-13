import { Pressable, Text, Linking, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, EMERGENCY_NUMBER } from '../constants/theme';
export default function EmergencyButton() {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Emergency call"
      onPress={() => Linking.openURL(`tel:${EMERGENCY_NUMBER}`)} style={({ pressed }) => [s.btn, pressed && { backgroundColor: colors.redDark }]}>
      <Ionicons name="call" size={36} color="#fff" />
      <View><Text style={s.title}>EMERGENCY CALL</Text><Text style={s.sub}>Dial {EMERGENCY_NUMBER}</Text></View>
    </Pressable>
  );
}
const s = StyleSheet.create({
  btn: { backgroundColor: colors.red, borderRadius: 20, padding: 24, flexDirection: 'row', alignItems: 'center', gap: 16, elevation: 4 },
  title: { color: '#fff', fontSize: 22, fontWeight: '800' }, sub: { color: '#FFE0E0', fontSize: 14 },
});
