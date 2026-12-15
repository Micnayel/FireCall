import FireMap from './FireMap';
import { colors } from '../constants/theme';
type P = { lat: number; lng: number };
// Tap the map or drag the pin to set the actual incident location.
export default function LocationPicker({ value, onChange }: { value: P | null; onChange: (p: P) => void }) {
  const c = value ?? { lat: 6.5, lng: 124.85 }; // Region XII default view until GPS/pin is set
  return (
    <FireMap
      key={value ? 'pin' : 'none'}
      style={{ height: 240, borderRadius: 16 }}
      center={c}
      zoom={value ? 15 : 9.5}
      onPressPoint={onChange}
      markers={
        value
          ? [{ id: 'incident', point: value, color: colors.red, draggable: true, onDragEnd: onChange }]
          : []
      }
    />
  );
}
