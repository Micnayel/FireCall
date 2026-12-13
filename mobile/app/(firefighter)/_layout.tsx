import { Stack } from 'expo-router';
import { colors } from '../../constants/theme';
export default function FFLayout() { return <Stack screenOptions={{ headerStyle: { backgroundColor: colors.gray }, headerTintColor: '#fff' }} />; }
