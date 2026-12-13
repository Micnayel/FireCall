import { View, Text, StyleSheet } from 'react-native';
import { colors, INCIDENT_STEPS } from '../constants/theme';
export default function StatusStepper({ current }: { current: number }) {
  return (
    <View>
      {INCIDENT_STEPS.map((label, i) => (
        <View key={label} style={s.row}>
          <View style={[s.dot, i <= current && { backgroundColor: colors.red, borderColor: colors.red }]} />
          <Text style={[s.label, i <= current && { color: colors.gray, fontWeight: '700' }]}>{label}</Text>
        </View>
      ))}
    </View>
  );
}
const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: colors.border, backgroundColor: '#fff' },
  label: { color: colors.grayMid },
});
