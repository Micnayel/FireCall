import { Pressable, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Href, useRouter } from 'expo-router';
import { colors } from '../constants/theme';
export default function ActionTile({ icon, label, href }: { icon: keyof typeof Ionicons.glyphMap; label: string; href: Href }) {
  const router = useRouter();
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push(href)} style={s.tile}>
      <Ionicons name={icon} size={30} color={colors.red} /><Text style={s.label}>{label}</Text>
    </Pressable>
  );
}
const s = StyleSheet.create({
  tile: { flex: 1, minWidth: '45%', backgroundColor: '#fff', borderRadius: 16, padding: 16, gap: 8, borderWidth: 1, borderColor: colors.border },
  label: { color: colors.gray, fontWeight: '700', fontSize: 15 },
});
