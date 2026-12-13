import { useState } from 'react';
import { Text, Pressable, Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../../hooks/useAuth';
import { Input, Btn, ErrorText, Screen } from '../../components/AuthForm';
import { colors } from '../../constants/theme';
export default function Register() {
  const { signUp } = useAuth(); const router = useRouter();
  const [f, setF] = useState({ name: '', phone: '', email: '', pw: '' }); const [bfp, setBfp] = useState(false);
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!f.name.trim() || !/^(\+63|0)\d{9,10}$/.test(f.phone.replace(/[\s-]/g, '')) || !f.email.includes('@') || f.pw.length < 8)
      return setErr('Complete all fields. Password needs 8+ characters.');
    setBusy(true);
    const e = await signUp(f.email.trim(), f.pw, { full_name: f.name.trim(), phone: f.phone.trim(), ...(bfp ? { requested_role: 'firefighter' } : {}) });
    setBusy(false); setErr(e);
    if (!e) router.replace(bfp ? '/pending' : '/');
  };
  return (
    <Screen>
      <Text style={{ fontSize: 28, fontWeight: '900', color: colors.gray }}>Create account</Text>
      <Input placeholder="Full name" value={f.name} onChangeText={v => setF({ ...f, name: v })} autoCapitalize="words" />
      <Input placeholder="Mobile number" value={f.phone} onChangeText={v => setF({ ...f, phone: v })} keyboardType="phone-pad" />
      <Input placeholder="Email" value={f.email} onChangeText={v => setF({ ...f, email: v })} keyboardType="email-address" />
      <Input placeholder="Password (8+ characters)" value={f.pw} onChangeText={v => setF({ ...f, pw: v })} secureTextEntry />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Switch value={bfp} onValueChange={setBfp} trackColor={{ true: colors.red }} /><Text style={{ flex: 1, color: colors.gray }}>I am BFP personnel (requires admin approval)</Text></View>
      <ErrorText msg={err} /><Btn label={busy ? 'Creating…' : 'REGISTER'} onPress={go} disabled={busy} />
    </Screen>
  );
}
