import { Pressable, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Href, useRouter } from 'expo-router';
import { colors } from '../constants/theme';
export default function ActionTile({ icon, label, href }: { icon: keyof typeof Ionicons.glyphMap; label: string; href: Href }) {
  const router = useRouter();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label}
      onPress={() => router.push(href)}
      style={({ pressed }) => [s.tile, pressed && { opacity: 0.8, transform: [{ scale: 0.98 }] }]}>
      <Ionicons name={icon} size={30} color={colors.red} /><Text style={s.label}>{label}</Text>
      <Ionicons name="arrow-forward-circle-outline" size={18} color={colors.grayMid} style={{ alignSelf: 'flex-end' }} />
    </Pressable>
  );
}
const s = StyleSheet.create({
  tile: { flex: 1, minWidth: '45%', backgroundColor: '#fff', borderRadius: 16, padding: 16, gap: 8, borderWidth: 1, borderColor: colors.border, elevation: 2, shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
  label: { color: colors.gray, fontWeight: '700', fontSize: 15 },
});
