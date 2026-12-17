import { useEffect, useRef } from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';
import Mapbox, { Camera, FillExtrusionLayer, LineLayer, MapView, PointAnnotation, ShapeSource } from '@rnmapbox/maps';
import { colors } from '../constants/theme';

export type LatLng = { lat: number; lng: number };
export type FireMarker = {
  id: string;
  point: LatLng;
  color?: string;
  draggable?: boolean;
  onDragEnd?: (p: LatLng) => void;
};

// Public (pk.*) token from EXPO_PUBLIC_MAPBOX_TOKEN (local .env / EAS secret
// env) — kept out of git; GitHub push protection blocks Mapbox tokens.
const TOKEN = process.env.EXPO_PUBLIC_MAPBOX_TOKEN ?? '';
try {
  if (TOKEN) Mapbox.setAccessToken(TOKEN);
  else console.warn('[FireMap] EXPO_PUBLIC_MAPBOX_TOKEN is not set — maps will not load.');
} catch {
  // Native module unavailable (e.g. Expo Go) — maps will not render there.
}

/**
 * Mapbox map used across citizen + firefighter screens.
 * `center`/`zoom` apply on mount; `fit` points re-frame whenever they change.
 */
export default function FireMap({
  style,
  center,
  zoom = 14,
  fit,
  markers = [],
  line,
  onPressPoint,
  interactive = true,
  pitch = 0,
  buildings = false,
}: {
  style?: StyleProp<ViewStyle>;
  center?: LatLng | null;
  zoom?: number;
  fit?: LatLng[] | null;
  markers?: FireMarker[];
  line?: LatLng[] | null;
  onPressPoint?: (p: LatLng) => void;
  interactive?: boolean;
  /** Camera pitch in degrees (0 = top-down, ~55 = 3D assessment view). */
  pitch?: number;
  /** Render extruded 3D buildings (best at zoom ≥ 15). */
  buildings?: boolean;
}) {
  const camera = useRef<Camera>(null);
  const fitKey = fit && fit.length > 1 ? fit.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(';') : '';

  useEffect(() => {
    if (!fit || fit.length < 2) return;
    const lngs = fit.map((p) => p.lng);
    const lats = fit.map((p) => p.lat);
    camera.current?.fitBounds(
      [Math.max(...lngs), Math.max(...lats)],
      [Math.min(...lngs), Math.min(...lats)],
      48,
      400,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  const shape =
    line && line.length > 1
      ? {
          type: 'Feature' as const,
          properties: {},
          geometry: { type: 'LineString' as const, coordinates: line.map((p) => [p.lng, p.lat] as [number, number]) },
        }
      : null;

  return (
    <View style={[{ overflow: 'hidden' }, style]}>
    <MapView
      style={{ flex: 1 }}
      styleURL="mapbox://styles/mapbox/streets-v12"
      logoEnabled={false}
      attributionEnabled
      scrollEnabled={interactive}
      zoomEnabled={interactive}
      pitchEnabled={interactive}
      rotateEnabled={interactive}
      onPress={
        onPressPoint
          ? (f) => {
              const c = (f as unknown as { geometry?: { coordinates?: [number, number] } }).geometry?.coordinates;
              if (c) onPressPoint({ lng: c[0], lat: c[1] });
            }
          : undefined
      }
    >
      <Camera
        ref={camera}
        pitch={pitch}
        defaultSettings={{
          centerCoordinate: center ? [center.lng, center.lat] : [124.85, 6.5],
          zoomLevel: zoom,
        }}
      />
      {buildings && (
        <FillExtrusionLayer
          id="buildings-3d"
          sourceID="composite"
          sourceLayerID="building"
          minZoomLevel={14}
          maxZoomLevel={24}
          style={{
            fillExtrusionColor: '#9aa5b1',
            fillExtrusionHeight: ['get', 'height'] as never,
            fillExtrusionBase: ['get', 'min_height'] as never,
            fillExtrusionOpacity: 0.75,
          }}
        />
      )}
      {shape && (
        <ShapeSource id="route-line" shape={shape}>
          <LineLayer
            id="route-line-layer"
            style={{ lineColor: colors.red, lineWidth: 5, lineCap: 'round', lineJoin: 'round' }}
          />
        </ShapeSource>
      )}
      {markers.map((m) => (
        <PointAnnotation
          key={m.id}
          id={m.id}
          coordinate={[m.point.lng, m.point.lat]}
          draggable={m.draggable}
          onDragEnd={
            m.onDragEnd
              ? (f) => {
                  const c = (f as unknown as { geometry?: { coordinates?: [number, number] } }).geometry?.coordinates;
                  if (c) m.onDragEnd!({ lng: c[0], lat: c[1] });
                }
              : undefined
          }
        >
          <View
            style={{
              width: 26,
              height: 26,
              borderRadius: 13,
              backgroundColor: m.color ?? colors.red,
              borderWidth: 3,
              borderColor: '#fff',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#fff' }} />
          </View>
        </PointAnnotation>
      ))}
    </MapView>
    </View>
  );
}
