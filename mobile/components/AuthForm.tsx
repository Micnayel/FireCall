import { View, TextInput, Text, Pressable, StyleSheet } from 'react-native';
import { colors } from '../constants/theme';
export const Input = (p: React.ComponentProps<typeof TextInput>) => <TextInput placeholderTextColor={colors.grayMid} autoCapitalize="none" {...p} style={[s.input, p.style]} />;
export const Btn = ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) => (
  <Pressable onPress={onPress} disabled={disabled} style={[s.btn, disabled && { opacity: 0.5 }]}><Text style={s.btnT}>{label}</Text></Pressable>);
export const ErrorText = ({ msg }: { msg: string | null }) => (msg ? <Text style={{ color: colors.red }}>{msg}</Text> : null);
export const Screen = ({ children }: { children: React.ReactNode }) => <View style={s.screen}>{children}</View>;
const s = StyleSheet.create({
  screen: { flex: 1, padding: 24, gap: 12, justifyContent: 'center', backgroundColor: '#fff' },
  input: { backgroundColor: colors.grayLight, borderRadius: 12, padding: 14, borderWidth: 1, borderColor: colors.border },
  btn: { backgroundColor: colors.red, padding: 16, borderRadius: 14, alignItems: 'center' }, btnT: { color: '#fff', fontWeight: '800', fontSize: 16 },
});
