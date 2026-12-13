import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Link } from 'expo-router';
import { useAuth } from '../hooks/useAuth';
import { colors } from '../constants/theme';
export default function AccountBar() {
  const { profile, isGuest, isStaff, signOut } = useAuth();
  return (
    <View style={s.row}>
      <Text style={{ color: colors.grayMid, flex: 1 }}>{isGuest ? 'Guest' : profile?.full_name ?? 'Signed in'}</Text>
      {isStaff && <Link href="/dashboard" style={s.link}>Firefighter Mode</Link>}
      {isGuest ? <Link href="/sign-in" style={s.link}>Sign in</Link> : <Pressable onPress={signOut}><Text style={s.link}>Sign out</Text></Pressable>}
    </View>);
}
const s = StyleSheet.create({ row: { flexDirection: 'row', gap: 16, alignItems: 'center' }, link: { color: colors.red, fontWeight: '700' } });
