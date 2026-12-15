import MapView, { Marker, MapPressEvent } from 'react-native-maps';
import { colors } from '../constants/theme';
type P = { lat: number; lng: number };
// Tap the map or drag the pin to set the actual incident location.
export default function LocationPicker({ value, onChange }: { value: P | null; onChange: (p: P) => void }) {
  const c = value ?? { lat: 6.5, lng: 124.85 }; // Region XII default view until GPS/pin is set
  const set = (e: MapPressEvent) => onChange({ lat: e.nativeEvent.coordinate.latitude, lng: e.nativeEvent.coordinate.longitude });
  return (
    <MapView key={value ? 'pin' : 'none'} style={{ height: 240, borderRadius: 16 }} onPress={set}
      initialRegion={{ latitude: c.lat, longitude: c.lng, latitudeDelta: value ? 0.01 : 1.2, longitudeDelta: value ? 0.01 : 1.2 }}>
      {value && <Marker draggable coordinate={{ latitude: value.lat, longitude: value.lng }} pinColor={colors.red}
        onDragEnd={e => onChange({ lat: e.nativeEvent.coordinate.latitude, lng: e.nativeEvent.coordinate.longitude })} />}
    </MapView>);
}
