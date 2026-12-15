import { ScrollView, Pressable, Text, StyleSheet } from 'react-native';
import { colors } from '../constants/theme';
export default function Chips<T extends string | number>({ items, value, onChange }: { items: { key: T; label: string }[]; value: T | null; onChange: (k: T) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {items.map(i => (<Pressable key={String(i.key)} onPress={() => onChange(i.key)} style={[s.chip, value === i.key && s.on]}><Text style={[s.t, value === i.key && { color: '#fff' }]}>{i.label}</Text></Pressable>))}
    </ScrollView>);
}
const s = StyleSheet.create({ chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border }, on: { backgroundColor: colors.red, borderColor: colors.red }, t: { color: colors.gray, fontWeight: '600' } });
