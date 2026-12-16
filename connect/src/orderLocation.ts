import * as Location from 'expo-location';

export type OrderLocation = {
  lat: number;
  lng: number;
  accuracy_m: number | null;
  at: string;
};

export type LocationFailure = 'denied' | 'blocked' | 'services_off' | 'timeout' | 'unavailable';

export type LocationResult =
  | { ok: true; location: OrderLocation }
  | { ok: false; reason: LocationFailure; message: string };

export const AUTO_FIX_TIMEOUT_MS = 12_000;
export const MANUAL_FIX_TIMEOUT_MS = 20_000;
const FALLBACK_MAX_AGE_MS = 120_000;
const FALLBACK_MAX_ACCURACY_M = 250;

function usable(latitude: number, longitude: number) {
  return Number.isFinite(latitude) && Number.isFinite(longitude)
    && latitude >= -90 && latitude <= 90
    && longitude >= -180 && longitude <= 180;
}

function toOrderLocation(fix: Location.LocationObject): OrderLocation | null {
  const { latitude, longitude, accuracy } = fix.coords;
  if (!usable(latitude, longitude)) return null;
  const meters = typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy >= 0 ? Math.round(accuracy * 10) / 10 : null;
  const stamp = Number.isFinite(fix.timestamp) && fix.timestamp > 0 ? fix.timestamp : Date.now();
  return {
    lat: Math.round(latitude * 1e6) / 1e6,
    lng: Math.round(longitude * 1e6) / 1e6,
    accuracy_m: meters,
    at: new Date(stamp).toISOString(),
  };
}

function fail(reason: LocationFailure, message: string): LocationResult {
  return { ok: false, reason, message };
}

/** Reads the phone's current GPS position for an order. Never throws. */
export async function captureOrderLocation(timeoutMs = MANUAL_FIX_TIMEOUT_MS): Promise<LocationResult> {
  try {
    if (!(await Location.hasServicesEnabledAsync())) {
      return fail('services_off', 'Location is turned off on this phone. Turn on GPS, then try again. You can still place the order without it.');
    }
    let permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted) permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) {
      return permission.canAskAgain === false
        ? fail('blocked', 'Location permission is blocked for this app. Allow it in the phone settings, then try again.')
        : fail('denied', 'Location permission was not allowed. Tap Record current location and choose Allow, or place the order without it.');
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const fix = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
        }),
      ]);
      const location = toOrderLocation(fix);
      if (location) return { ok: true, location };
      return fail('unavailable', 'The phone returned an unusable location. Try again.');
    } catch {
      const last = await Location.getLastKnownPositionAsync({
        maxAge: FALLBACK_MAX_AGE_MS,
        requiredAccuracy: FALLBACK_MAX_ACCURACY_M,
      }).catch(() => null);
      const location = last ? toOrderLocation(last) : null;
      if (location) return { ok: true, location };
      return fail('timeout', 'Could not get a GPS fix. Move to an open spot, make sure GPS is on, then try again.');
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return fail('unavailable', 'Could not read the location on this phone. Try again, or place the order without it.');
  }
}

export function mapsUrl(location: { lat: number; lng: number }) {
  return `https://www.google.com/maps/search/?api=1&query=${location.lat.toFixed(6)},${location.lng.toFixed(6)}`;
}

export function accuracyLabel(accuracy: number | null | undefined) {
  if (accuracy == null || !Number.isFinite(accuracy)) return '';
  return `±${Math.round(accuracy)} m`;
}
