import { useState } from 'react';
import { ScrollView, Text, TextInput, Pressable, Alert, StyleSheet } from 'react-native';
import { colors } from '../../constants/theme';
const FIELDS = [
  ['reporterName', 'Reporter Name', true], ['contact', 'Contact Number', true], ['type', 'Incident Type (house, vehicle, grass...)', true],
  ['description', 'Fire Description', true], ['address', 'Incident Address', true], ['province', 'Province', true],
  ['city', 'City / Municipality', true], ['barangay', 'Barangay', true],
] as const;
export default function ReportFire() {
  const [f, setF] = useState<Record<string, string>>({});
  const [err, setErr] = useState<Record<string, boolean>>({});
  const submit = () => {
    const e: Record<string, boolean> = {}; FIELDS.forEach(([k]) => { if (!f[k]?.trim()) e[k] = true; });
    if (f.contact && !/^(\+63|0)\d{9,10}$/.test(f.contact.replace(/[\s-]/g, ''))) e.contact = true;
    setErr(e);
    if (Object.keys(e).length) return Alert.alert('Please complete the highlighted fields');
    Alert.alert('Form valid', 'Saving to Supabase is added in Phase 6.');
  };
  return (
    <ScrollView style={{ backgroundColor: colors.grayLight }} contentContainerStyle={{ padding: 16, gap: 10 }} keyboardShouldPersistTaps="handled">
      <Text style={s.note}>Is anyone in danger? Call the emergency line first.</Text>
      {FIELDS.map(([k, label]) => (
        <TextInput key={k} placeholder={label} value={f[k] ?? ''} onChangeText={v => setF({ ...f, [k]: v })} multiline={k === 'description'}
          keyboardType={k === 'contact' ? 'phone-pad' : 'default'} style={[s.input, err[k] && { borderColor: colors.red }]} />
      ))}
      <Text style={s.hint}>GPS pin, map picker and optional photo are added in Phase 6.</Text>
      <Pressable onPress={submit} style={s.btn}><Text style={s.btnT}>SUBMIT REPORT</Text></Pressable>
    </ScrollView>
  );
}
const s = StyleSheet.create({
  note: { backgroundColor: '#fff', padding: 12, borderRadius: 12, color: colors.red, fontWeight: '700' },
  input: { backgroundColor: '#fff', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: colors.border },
  hint: { color: colors.grayMid, fontSize: 12 }, btn: { backgroundColor: colors.red, padding: 18, borderRadius: 14, alignItems: 'center' }, btnT: { color: '#fff', fontWeight: '900', fontSize: 16 },
});
