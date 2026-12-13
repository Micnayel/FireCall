import { View, Text } from 'react-native';
import { useAuth } from '../../hooks/useAuth';
import { colors } from '../../constants/theme';
export default function Dashboard() {
  const { profile, role } = useAuth();
  return (<View style={{ flex: 1, padding: 24, gap: 8, backgroundColor: colors.grayLight }}>
    <Text style={{ fontSize: 22, fontWeight: '900', color: colors.gray }}>Firefighter Dashboard</Text>
    <Text style={{ color: colors.grayMid }}>{profile?.full_name} · {role}</Text>
    <Text style={{ color: colors.grayMid }}>Assigned incidents, notifications and routing arrive in Phase 7.</Text></View>);
}
