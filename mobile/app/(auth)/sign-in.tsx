import { useState } from 'react';
import { Text, Pressable } from 'react-native';
import { Link, useRouter } from 'expo-router';
import { useAuth } from '../../hooks/useAuth';
import { Input, Btn, ErrorText, Screen } from '../../components/AuthForm';
import { colors } from '../../constants/theme';
export default function SignIn() {
  const { signIn } = useAuth(); const router = useRouter();
  const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!email.includes('@') || pw.length < 8) return setErr('Enter a valid email and a password of at least 8 characters.');
    setBusy(true); setErr(await signIn(email.trim(), pw)); setBusy(false);
    router.replace('/'); // citizens land on Home; verified staff see a Firefighter Mode entry there
  };
  return (
    <Screen>
      <Text style={{ fontSize: 28, fontWeight: '900', color: colors.gray }}>Sign in to FireCall</Text>
      <Input placeholder="Email" value={email} onChangeText={setEmail} keyboardType="email-address" />
      <Input placeholder="Password" value={pw} onChangeText={setPw} secureTextEntry />
      <ErrorText msg={err} /><Btn label={busy ? 'Signing in…' : 'SIGN IN'} onPress={go} disabled={busy} />
      <Link href="/register" asChild><Pressable><Text style={{ color: colors.red, textAlign: 'center' }}>Create an account</Text></Pressable></Link>
    </Screen>
  );
}
