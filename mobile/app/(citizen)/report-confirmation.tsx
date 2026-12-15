import { View, Text, Pressable, Linking, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import StatusStepper from '../../components/StatusStepper';
import { colors, EMERGENCY_NUMBER } from '../../constants/theme';
export default function Confirmation() {
  const { ref, photoOk } = useLocalSearchParams<{ ref: string; photoOk: string }>(); const router = useRouter();
  return (
    <View style={{ flex: 1, padding: 20, gap: 14, backgroundColor: colors.grayLight }}>
      <View style={s.card}><Text style={s.ok}>Report received</Text><Text style={{ color: colors.grayMid }}>Reference number</Text><Text style={s.ref} selectable>{ref}</Text>
        <Text style={{ color: colors.grayMid }}>Keep this number. Dispatchers have been notified.</Text></View>
      {photoOk === '0' && <Text style={s.warn}>Your report was saved, but the photo could not be uploaded.</Text>}
      <View style={s.card}><StatusStepper current={0} /></View>
      <Pressable style={s.call} onPress={() => Linking.openURL(`tel:${EMERGENCY_NUMBER}`)}><Text style={s.callT}>STILL IN DANGER? CALL {EMERGENCY_NUMBER}</Text></Pressable>
      <Pressable style={s.btn} onPress={() => router.replace('/incident-history')}><Text style={s.btnT}>TRACK MY REPORT</Text></Pressable>
    </View>);
}
const s = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, gap: 4 }, ok: { color: colors.ok, fontWeight: '900', fontSize: 22 }, ref: { fontSize: 24, fontWeight: '900', color: colors.gray },
  warn: { backgroundColor: '#FFF3C4', color: '#7A5A00', padding: 12, borderRadius: 12 }, call: { backgroundColor: colors.red, padding: 16, borderRadius: 14, alignItems: 'center' }, callT: { color: '#fff', fontWeight: '900' },
  btn: { borderWidth: 2, borderColor: colors.red, padding: 14, borderRadius: 14, alignItems: 'center' }, btnT: { color: colors.red, fontWeight: '900' },
});
