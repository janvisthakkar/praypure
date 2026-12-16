import { PermissionsAndroid, Platform } from 'react-native';
import { randomUUID } from 'expo-crypto';
import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';
import * as TaskManager from 'expo-task-manager';

import { getTrackingConfig, sendLocationPings, supabase, type LocationPing, type TrackingConfig } from './api';

export const TRACKING_TASK = 'pp-location-tracking';

const STATE_KEY = 'pp.track.state';
const CONSENT_PREFIX = 'pp.track.consent.';
const CHUNK = 1800;
const MAX_PARTS = 16;
const MAX_QUEUE = 80;
const MAX_ACCURACY_M = 500;
const CONFIG_TTL_MS = 2 * 60 * 60 * 1000;
const FLUSH_AFTER_POINTS = 4;
const FLUSH_AFTER_MS = 60 * 60 * 1000;
const MAX_AGE_MS = 6 * 24 * 60 * 60 * 1000;
const FIX_TIMEOUT_MS = 15_000;

type LastPoint = { lat: number; lng: number; at: number; day: string };
type State = {
  userId: string | null;
  config: TrackingConfig | null;
  configAt: number;
  last: LastPoint | null;
  lastSavedAt: number;
  queue: LocationPing[];
  serviceInterval: number;
};

export type TrackingState =
  | 'running'
  | 'resting'
  | 'unsupported'
  | 'not_applicable'
  | 'disabled'
  | 'needs_permission'
  | 'error';

export type TrackingStatus = {
  state: TrackingState;
  message: string;
  allTheTime: boolean;
};

const emptyState = (): State => ({
  userId: null, config: null, configAt: 0, last: null, lastSavedAt: 0, queue: [], serviceInterval: 0,
});

async function readState(): Promise<State> {
  try {
    const count = Number(await SecureStore.getItemAsync(`${STATE_KEY}.n`));
    if (!Number.isInteger(count) || count < 1 || count > MAX_PARTS) return emptyState();
    let text = '';
    for (let index = 0; index < count; index += 1) {
      const part = await SecureStore.getItemAsync(`${STATE_KEY}.${index}`);
      if (part === null) return emptyState();
      text += part;
    }
    const parsed = JSON.parse(text) as Partial<State>;
    return {
      ...emptyState(),
      ...parsed,
      queue: Array.isArray(parsed.queue) ? parsed.queue : [],
    };
  } catch {
    return emptyState();
  }
}

async function writeState(state: State): Promise<void> {
  let queue = state.queue;
  let text = JSON.stringify({ ...state, queue });
  while (text.length > CHUNK * MAX_PARTS - 200 && queue.length > 1) {
    queue = queue.slice(Math.ceil(queue.length / 4));
    text = JSON.stringify({ ...state, queue });
  }
  const parts = Math.ceil(text.length / CHUNK);
  for (let index = 0; index < parts; index += 1) {
    await SecureStore.setItemAsync(`${STATE_KEY}.${index}`, text.slice(index * CHUNK, (index + 1) * CHUNK));
  }
  await SecureStore.setItemAsync(`${STATE_KEY}.n`, String(parts));
  for (let index = parts; index < MAX_PARTS; index += 1) {
    await SecureStore.deleteItemAsync(`${STATE_KEY}.${index}`).catch(() => undefined);
  }
}

async function clearState(): Promise<void> {
  await SecureStore.deleteItemAsync(`${STATE_KEY}.n`).catch(() => undefined);
  for (let index = 0; index < MAX_PARTS; index += 1) {
    await SecureStore.deleteItemAsync(`${STATE_KEY}.${index}`).catch(() => undefined);
  }
}

let chain: Promise<unknown> = Promise.resolve();
function exclusive<T>(run: () => Promise<T>): Promise<T> {
  const next = chain.then(run, run);
  chain = next.catch(() => undefined);
  return next;
}

function ist(ms: number) {
  const date = new Date(ms + 330 * 60_000);
  return {
    day: date.toISOString().slice(0, 10),
    minutes: date.getUTCHours() * 60 + date.getUTCMinutes(),
    weekday: date.getUTCDay(),
  };
}

function clock(text: string) {
  const [hour, minute] = text.split(':');
  return Number(hour) * 60 + Number(minute || 0);
}

type Phase = 'before' | 'work' | 'after' | 'weekly_off' | 'leave' | 'disabled';

function phaseOf(config: TrackingConfig, ms: number): Phase {
  if (!config.enabled) return 'disabled';
  const now = ist(ms);
  if (config.weekly_holiday !== null && config.weekly_holiday === now.weekday) return 'weekly_off';
  if (config.on_leave_today && config.today === now.day) return 'leave';
  if (now.minutes < clock(config.work_start)) return 'before';
  if (now.minutes > clock(config.work_end)) return 'after';
  return 'work';
}

function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 6_371_000 * 2 * Math.asin(Math.min(1, Math.sqrt(x)));
}

async function stopService() {
  try {
    if (await Location.hasStartedLocationUpdatesAsync(TRACKING_TASK)) {
      await Location.stopLocationUpdatesAsync(TRACKING_TASK);
    }
  } catch {
    // The service may already be gone.
  }
}

async function currentUserId(): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.user.id ?? null;
  } catch {
    return null;
  }
}

async function loadConfig(state: State, force: boolean): Promise<TrackingConfig | null> {
  const now = Date.now();
  const sameDay = state.config?.today === ist(now).day;
  if (!force && state.config && sameDay && now - state.configAt < CONFIG_TTL_MS) return state.config;
  try {
    const fresh = await getTrackingConfig();
    if (fresh) {
      state.config = fresh;
      state.configAt = now;
      return fresh;
    }
  } catch {
    // Offline: fall back to the cached settings for the same day.
  }
  return sameDay ? state.config : null;
}

async function flushQueue(state: State): Promise<boolean> {
  const cutoff = Date.now() - MAX_AGE_MS;
  state.queue = state.queue.filter(item => Date.parse(item.at) >= cutoff).slice(-MAX_QUEUE);
  if (!state.queue.length) return true;
  try {
    await sendLocationPings(state.queue.slice(0, 100));
    state.queue = state.queue.slice(100);
    return state.queue.length === 0;
  } catch {
    return false;
  }
}

type Fix = { lat: number; lng: number; accuracy: number | null; at: number };

async function recordLocked(fix: Fix, source: LocationPing['source']): Promise<void> {
  const state = await readState();
  const userId = await currentUserId();
  if (!userId) {
    await stopService();
    await clearState();
    return;
  }
  if (state.userId && state.userId !== userId) {
    state.queue = [];
    state.last = null;
    state.config = null;
  }
  state.userId = userId;

  const config = await loadConfig(state, false);
  if (!config) {
    await writeState(state);
    return;
  }
  const phase = phaseOf(config, fix.at);
  if (phase === 'after' || phase === 'weekly_off' || phase === 'leave' || phase === 'disabled') {
    await flushQueue(state);
    await writeState(state);
    await stopService();
    return;
  }
  if (phase === 'before') {
    await writeState(state);
    return;
  }
  if (fix.accuracy !== null && fix.accuracy > MAX_ACCURACY_M) return;

  const day = ist(fix.at).day;
  const last = state.last && state.last.day === day ? state.last : null;
  let kind = source;
  if (last) {
    const moved = metres(last, fix);
    const quietFor = fix.at - last.at;
    const heartbeatDue = quietFor >= config.heartbeat_minutes * 60_000;
    if (moved <= config.min_distance_m) {
      if (!heartbeatDue) {
        await writeState(state);
        return;
      }
      kind = 'heartbeat';
    }
    if (quietFor < Math.min(config.interval_minutes, 5) * 60_000 && source === 'background') {
      await writeState(state);
      return;
    }
  }

  state.queue.push({
    id: randomUUID(),
    lat: Number(fix.lat.toFixed(6)),
    lng: Number(fix.lng.toFixed(6)),
    accuracy_m: fix.accuracy === null ? null : Math.round(fix.accuracy * 10) / 10,
    at: new Date(fix.at).toISOString(),
    source: kind,
  });
  state.last = { lat: fix.lat, lng: fix.lng, at: fix.at, day };
  state.lastSavedAt = Date.now();

  const oldest = Date.parse(state.queue[0].at);
  const shouldFlush = !last || source === 'app_open' || state.queue.length >= FLUSH_AFTER_POINTS
    || Date.now() - oldest >= FLUSH_AFTER_MS;
  if (shouldFlush) await flushQueue(state);
  await writeState(state);
}

export function recordPoint(fix: Fix, source: LocationPing['source']) {
  return exclusive(() => recordLocked(fix, source));
}

TaskManager.defineTask(TRACKING_TASK, async ({ data, error }) => {
  if (error) return;
  const locations = (data as { locations?: Location.LocationObject[] } | undefined)?.locations;
  const latest = locations?.[locations.length - 1];
  if (!latest) return;
  try {
    await recordPoint({
      lat: latest.coords.latitude,
      lng: latest.coords.longitude,
      accuracy: latest.coords.accuracy ?? null,
      at: latest.timestamp || Date.now(),
    }, 'background');
  } catch {
    // The next interval tries again; queued points stay on the phone.
  }
});

export async function trackingPermissions() {
  const [foreground, background] = await Promise.all([
    Location.getForegroundPermissionsAsync(),
    Location.getBackgroundPermissionsAsync(),
  ]);
  return { foreground: foreground.granted, background: background.granted };
}

export async function requestTrackingPermissions(): Promise<'all_the_time' | 'while_using' | 'denied'> {
  const foreground = await Location.requestForegroundPermissionsAsync();
  if (!foreground.granted) return 'denied';
  if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
    try {
      await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    } catch {
      // Tracking still works; only the notification may stay hidden.
    }
  }
  const background = await Location.requestBackgroundPermissionsAsync();
  return background.granted ? 'all_the_time' : 'while_using';
}

export async function readConsent(userId: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(CONSENT_PREFIX + userId);
  } catch {
    return null;
  }
}

export async function writeConsent(userId: string, value: 'accepted' | 'later') {
  const stamp = value === 'later' ? `later:${ist(Date.now()).day}` : `accepted:${new Date().toISOString()}`;
  await SecureStore.setItemAsync(CONSENT_PREFIX + userId, stamp);
}

function restingMessage(phase: Phase, config: TrackingConfig) {
  if (phase === 'leave') return 'Leave today. Location is not recorded.';
  if (phase === 'weekly_off') return 'Weekly off. Location is not recorded.';
  if (phase === 'disabled') return 'Location tracking is switched off by the office.';
  return `Outside working hours (${config.work_start}–${config.work_end}). Location is not recorded.`;
}

async function startService(config: TrackingConfig, state: State) {
  await Location.startLocationUpdatesAsync(TRACKING_TASK, {
    accuracy: Location.Accuracy.Balanced,
    timeInterval: config.interval_minutes * 60_000,
    distanceInterval: 0,
    showsBackgroundLocationIndicator: false,
    pausesUpdatesAutomatically: false,
    foregroundService: {
      notificationTitle: 'PrayPure Connect field tracking',
      notificationBody: `Location is recorded about every ${config.interval_minutes} min during working hours (${config.work_start}–${config.work_end}).`,
      killServiceOnDestroy: false,
    },
  });
  state.serviceInterval = config.interval_minutes;
}

async function syncLocked(): Promise<{ status: TrackingStatus; fix: boolean }> {
  const state = await readState();
  const userId = await currentUserId();
  if (!userId) {
    await stopService();
    return { status: { state: 'not_applicable', message: 'Sign in to start.', allTheTime: false }, fix: false };
  }
  if (state.userId && state.userId !== userId) {
    state.queue = [];
    state.last = null;
    state.config = null;
  }
  state.userId = userId;

  const config = await loadConfig(state, true);
  if (!config) {
    await writeState(state);
    return { status: { state: 'error', message: 'Could not check the tracking settings. It will retry when the network is back.', allTheTime: false }, fix: false };
  }
  if (config.reason === 'not_salesman') {
    await writeState(state);
    await stopService();
    return { status: { state: 'not_applicable', message: '', allTheTime: false }, fix: false };
  }

  const phase = phaseOf(config, Date.now());
  const permissions = await trackingPermissions();
  const allTheTime = permissions.background;
  if (phase === 'after' || phase === 'weekly_off' || phase === 'leave' || phase === 'disabled') {
    await flushQueue(state);
    await writeState(state);
    await stopService();
    return {
      status: { state: phase === 'disabled' ? 'disabled' : 'resting', message: restingMessage(phase, config), allTheTime },
      fix: false,
    };
  }
  if (!permissions.foreground) {
    await writeState(state);
    return { status: { state: 'needs_permission', message: 'Location tracking is off. Allow location access for PrayPure Connect.', allTheTime }, fix: false };
  }

  await flushQueue(state);
  let started = false;
  try {
    started = await Location.hasStartedLocationUpdatesAsync(TRACKING_TASK);
    if (started && state.serviceInterval !== config.interval_minutes) {
      await Location.stopLocationUpdatesAsync(TRACKING_TASK);
      started = false;
    }
    if (!started) await startService(config, state);
  } catch (err) {
    await writeState(state);
    const detail = err instanceof Error ? err.message : '';
    return {
      status: {
        state: 'error',
        message: /background|permission/i.test(detail)
          ? 'Location tracking is off. Allow location for PrayPure Connect in phone settings.'
          : 'Location tracking could not start. Open the app again during working hours.',
        allTheTime,
      },
      fix: false,
    };
  }
  await writeState(state);
  return {
    status: {
      state: 'running',
      message: phase === 'before' ? `Tracking starts at ${config.work_start}.` : `Location is recorded about every ${config.interval_minutes} min until ${config.work_end}.`,
      allTheTime,
    },
    fix: phase === 'work',
  };
}

export async function syncTracking(): Promise<TrackingStatus> {
  if (Platform.OS !== 'android') {
    return { state: 'unsupported', message: '', allTheTime: false };
  }
  const result = await exclusive(syncLocked);
  if (result.fix) {
    try {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const position = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), FIX_TIMEOUT_MS); }),
      ]).finally(() => clearTimeout(timer));
      await recordPoint({
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracy: position.coords.accuracy ?? null,
        at: position.timestamp || Date.now(),
      }, 'app_open');
    } catch {
      // The first background point will arrive on the next interval.
    }
  }
  return result.status;
}

export async function stopTracking(options: { flush?: boolean; clear?: boolean } = {}): Promise<void> {
  if (Platform.OS !== 'android') return;
  await exclusive(async () => {
    if (options.flush) {
      const state = await readState();
      if (state.queue.length && await currentUserId()) {
        await flushQueue(state);
        await writeState(state);
      }
    }
    await stopService();
    if (options.clear) await clearState();
  });
}

export async function flushTracking(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await exclusive(async () => {
    const state = await readState();
    if (!state.queue.length || !(await currentUserId())) return;
    await flushQueue(state);
    await writeState(state);
  });
}
