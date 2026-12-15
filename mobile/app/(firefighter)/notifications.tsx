import { Stack } from 'expo-router';
import NotificationsList from '../../components/NotificationsList';
import { colors } from '../../constants/theme';

export default function FirefighterNotifications() {
  return (
    <>
      <Stack.Screen options={{ title: 'Notifications', headerStyle: { backgroundColor: colors.gray }, headerTintColor: '#fff' }} />
      <NotificationsList />
    </>
  );
}
