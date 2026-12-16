import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';

import type { Profile } from './api';
import {
  flushTracking, readConsent, requestTrackingPermissions, syncTracking, trackingPermissions, writeConsent,
  type TrackingStatus,
} from './tracking';

export type TrackingInfo = {
  applies: boolean;
  status: TrackingStatus | null;
  needsConsent: boolean;
  busy: boolean;
  accept: () => Promise<void>;
  later: () => Promise<void>;
  fix: () => Promise<void>;
  refresh: () => Promise<void>;
};

function today() {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

export function useTracking(profile: Profile): TrackingInfo {
  const applies = Platform.OS === 'android' && profile.role === 'salesman' && Boolean(profile.employee_id);
  const [status, setStatus] = useState<TrackingStatus | null>(null);
  const [consent, setConsent] = useState<'unknown' | 'needed' | 'done'>(applies ? 'unknown' : 'done');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  useEffect(() => {
    if (!applies) return;
    let live = true;
    void readConsent(profile.user_id).then(value => {
      if (!live) return;
      const settled = Boolean(value?.startsWith('accepted')) || value === `later:${today()}`;
      setConsent(settled ? 'done' : 'needed');
    });
    return () => { live = false; };
  }, [applies, profile.user_id]);

  const refresh = useCallback(async () => {
    if (!applies || running.current) return;
    running.current = true;
    try {
      setStatus(await syncTracking());
    } catch {
      setStatus({ state: 'error', message: 'Location tracking could not be checked.', allTheTime: false });
    } finally {
      running.current = false;
    }
  }, [applies]);

  useEffect(() => {
    if (!applies || consent !== 'done') return;
    void refresh();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void refresh();
    });
    return () => subscription.remove();
  }, [applies, consent, refresh]);

  const accept = useCallback(async () => {
    setBusy(true);
    try {
      await requestTrackingPermissions();
      await writeConsent(profile.user_id, 'accepted');
      setConsent('done');
    } finally {
      setBusy(false);
    }
  }, [profile.user_id]);

  const later = useCallback(async () => {
    await writeConsent(profile.user_id, 'later');
    setConsent('done');
  }, [profile.user_id]);

  const fix = useCallback(async () => {
    setBusy(true);
    try {
      const before = await trackingPermissions();
      if (!before.foreground || !before.background) {
        const result = await requestTrackingPermissions();
        const after = await trackingPermissions();
        if (result === 'denied' || (!after.foreground && !before.foreground)) {
          await Linking.openSettings().catch(() => undefined);
        }
      }
      await writeConsent(profile.user_id, 'accepted');
      await refresh();
      await flushTracking();
    } finally {
      setBusy(false);
    }
  }, [profile.user_id, refresh]);

  return { applies, status, needsConsent: applies && consent === 'needed', busy, accept, later, fix, refresh };
}
