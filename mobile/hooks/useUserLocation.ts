import { useEffect, useState } from 'react';
import * as Location from 'expo-location';
// Uses the location only if permission was already granted; never prompts by itself.
export function useUserLocation() {
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  useEffect(() => {
    (async () => {
      const p = await Location.getForegroundPermissionsAsync();
      if (!p.granted) return;
      const l = (await Location.getLastKnownPositionAsync()) ?? (await Location.getCurrentPositionAsync({}));
      setPos({ lat: l.coords.latitude, lng: l.coords.longitude });
    })().catch(() => {});
  }, []);
  return pos;
}
