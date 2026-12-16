import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import { getCities, getCityAreas, type City } from './api';

type Saved = { city: string; area: string };

function storeKey(userId: string) {
  return `pp.shopfilter.${userId.replace(/[^a-zA-Z0-9._-]/g, '')}`;
}

async function readSaved(userId: string): Promise<Saved> {
  try {
    const raw = await SecureStore.getItemAsync(storeKey(userId));
    const parsed = raw ? JSON.parse(raw) as Partial<Saved> : {};
    return { city: typeof parsed.city === 'string' ? parsed.city : '', area: typeof parsed.area === 'string' ? parsed.area : '' };
  } catch {
    return { city: '', area: '' };
  }
}

function writeSaved(userId: string, value: Saved) {
  void SecureStore.setItemAsync(storeKey(userId), JSON.stringify(value)).catch(() => undefined);
}

/**
 * City then Area, both from the database. The last city and area are remembered per user;
 * with one city it is chosen automatically. When the server has no cities yet, cityId stays ''
 * and the area list falls back to the saved area names.
 */
export function useShopFilter(userId: string, options: { remember?: boolean; cityId?: string; area?: string } = {}) {
  const remember = options.remember ?? true;
  const [cities, setCities] = useState<City[]>([]);
  const [cityId, setCityId] = useState('');
  const [area, setArea] = useState('');
  const [areas, setAreas] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const seed = useRef(options);

  useEffect(() => {
    let live = true;
    void (async () => {
      let list: City[] = [];
      try {
        list = (await getCities()) ?? [];
      } catch {
        list = [];
      }
      const saved = await readSaved(userId);
      if (!live) return;
      const wantedCity = seed.current.cityId || saved.city;
      const city = list.find(item => item.id === wantedCity) ?? list[0];
      const sameCity = !!city && city.id === wantedCity;
      setCities(list);
      setCityId(city?.id ?? '');
      setArea(seed.current.area !== undefined ? seed.current.area : sameCity ? saved.area : '');
      setReady(true);
    })();
    return () => { live = false; };
  }, [userId]);

  useEffect(() => {
    if (!ready) return;
    let live = true;
    setError('');
    getCityAreas(cityId || null)
      .then(names => { if (live) setAreas(names); })
      .catch(() => { if (live) { setAreas([]); setError('Could not load areas. Pick a city again to retry.'); } });
    return () => { live = false; };
  }, [cityId, ready]);

  const apply = useCallback((nextCity: string, nextArea: string) => {
    setCityId(nextCity);
    setArea(nextArea);
    if (remember) writeSaved(userId, { city: nextCity, area: nextArea });
  }, [remember, userId]);

  const chooseCity = useCallback((next: string) => apply(next, ''), [apply]);
  const chooseArea = useCallback((next: string) => apply(cityId, next), [apply, cityId]);

  const areaOptions = useMemo(() => {
    const names = [...areas];
    if (area && !names.some(name => name.toLowerCase() === area.toLowerCase())) names.push(area);
    return names.map(name => ({ value: name, label: name }));
  }, [area, areas]);
  const areaValue = areaOptions.find(option => option.value.toLowerCase() === area.toLowerCase())?.value ?? '';

  return { cities, cityId, area: areaValue, areaOptions, ready, error, chooseCity, chooseArea, apply };
}
