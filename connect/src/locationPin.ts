import * as Location from 'expo-location';

export type Pin = { latitude: number; longitude: number };

function usable(latitude: number, longitude: number) {
  return Number.isFinite(latitude) && Number.isFinite(longitude)
    && latitude >= -90 && latitude <= 90
    && longitude >= -180 && longitude <= 180;
}

/** A pin from this phone, or null when location is off, denied, or unavailable. */
export async function readPin(): Promise<Pin | null> {
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const fix = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('location timeout')), 12_000);
        }),
      ]);
      if (Date.now() - fix.timestamp > 120_000) return null;
      const { latitude, longitude } = fix.coords;
      return usable(latitude, longitude) ? { latitude, longitude } : null;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}
