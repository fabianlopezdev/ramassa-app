/**
 * The menu's numbers (RAPP-1014): what waits for her in each queue she may
 * open, read on load, every minute while the tab is visible, when the window
 * gets focus, and after every page load or refresh of the router, which
 * covers her own actions (each one calls router.invalidate) and the 10 s
 * refresh of the live pages (RAPP-1013). Unread chats come live from the
 * messaging hook. A failed read keeps the numbers she sees.
 */
import type { MenuAttention } from '@/lib/menu-attention';
import { useUnreadMessageCount } from '@/lib/messaging';
import { supabase } from '@/lib/supabase';
import { useRouter } from '@tanstack/react-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@ramassa/shared/auth';
import {
  fetchStaffAttentionCounts,
  NO_STAFF_ATTENTION,
  staffAttentionKinds,
  type StaffAttentionCounts,
  type StaffAttentionKind,
} from '@ramassa/shared/staff-attention';

const REFRESH_INTERVAL_MS = 60_000;

export function useMenuAttention(): MenuAttention {
  const { session, permissions } = useAuth();
  const userId = session?.user.id ?? null;
  const router = useRouter();
  // Only for someone with the inbox, so the design role asks nothing.
  const messages = useUnreadMessageCount(permissions.has('messages.inbox'));
  // A string key keeps the kinds stable while her permissions stay the same.
  const kindsKey = staffAttentionKinds(permissions).join(',');
  const kinds = useMemo(
    () => (kindsKey === '' ? [] : (kindsKey.split(',') as StaffAttentionKind[])),
    [kindsKey],
  );
  const [counts, setCounts] = useState<StaffAttentionCounts>(NO_STAFF_ATTENTION);
  const controller = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    controller.current?.abort();
    if (userId === null || kinds.length === 0) {
      setCounts(NO_STAFF_ATTENTION);
      return;
    }
    const current = new AbortController();
    controller.current = current;
    try {
      const next = await fetchStaffAttentionCounts(supabase, kinds, current.signal);
      if (!current.signal.aborted) setCounts(next);
    } catch {
      // Keep the numbers she sees.
    }
  }, [kinds, userId]);

  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, REFRESH_INTERVAL_MS);
    window.addEventListener('focus', onFocus);
    const unsubscribe = router.subscribe('onResolved', () => void refresh());
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      unsubscribe();
      controller.current?.abort();
    };
  }, [refresh, router]);

  return useMemo(() => ({ ...counts, messages }), [counts, messages]);
}
