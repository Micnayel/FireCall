import { describe, expect, it, jest } from '@jest/globals';

jest.mock('../supabase', () => ({
  supabase: { functions: { invoke: jest.fn() } },
}));

import { haversineKm } from '../stations';
import { decodePolyline, fetchRoute } from '../routing';
import { supabase } from '../supabase';

describe('haversineKm', () => {
  it('is zero for identical points', () => {
    expect(haversineKm({ lat: 6.5, lng: 124.85 }, { lat: 6.5, lng: 124.85 })).toBeCloseTo(0, 6);
  });

  it('matches the Koronadal demo distance (~1.7 km)', () => {
    const d = haversineKm({ lat: 6.49, lng: 124.84 }, { lat: 6.5042, lng: 124.8455 });
    expect(d).toBeGreaterThan(1.6);
    expect(d).toBeLessThan(1.8);
  });

  it('is symmetric', () => {
    const a = { lat: 6.5031, lng: 124.8469 };
    const b = { lat: 7.0, lng: 125.5 };
    expect(haversineKm(a, b)).toBeCloseTo(haversineKm(b, a), 9);
  });
});

describe('decodePolyline', () => {
  it('decodes the canonical Google example', () => {
    const pts = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    expect(pts).toHaveLength(3);
    expect(pts[0].latitude).toBeCloseTo(38.5, 4);
    expect(pts[0].longitude).toBeCloseTo(-120.2, 4);
    expect(pts[2].latitude).toBeCloseTo(43.252, 4);
    expect(pts[2].longitude).toBeCloseTo(-126.453, 4);
  });

  it('returns an empty array for an empty string', () => {
    expect(decodePolyline('')).toEqual([]);
  });
});

describe('fetchRoute', () => {
  const assignment = { assignment_id: 'a-1' } as never;
  const invokeMock = supabase.functions.invoke as unknown as {
    mockResolvedValue: (v: { data: unknown; error: unknown }) => void;
    mock: { calls: unknown[][] };
  };

  it('throws when the edge function returns an error payload', async () => {
    invokeMock.mockResolvedValue({ data: { error: 'Assignment not found' }, error: null });
    await expect(fetchRoute(assignment)).rejects.toThrow('Assignment not found');
  });

  it('throws when the function itself fails', async () => {
    invokeMock.mockResolvedValue({ data: null, error: new Error('503') });
    await expect(fetchRoute(assignment)).rejects.toThrow();
  });

  it('passes assignment_id and origin through', async () => {
    invokeMock.mockResolvedValue({
      data: { road_based: true, routes: [], destination: null, origin: null, straight_km: null, note: null },
      error: null,
    });
    const r = await fetchRoute(assignment, { lat: 6.49, lng: 124.84 });
    const [fn, opts] = invokeMock.mock.calls[invokeMock.mock.calls.length - 1];
    expect(fn).toBe('route-to-incident');
    expect(opts).toEqual({ body: { assignment_id: 'a-1', lat: 6.49, lng: 124.84 } });
    expect(r.road_based).toBe(true);
  });
});
