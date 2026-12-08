import { useCallback, useState } from 'react';

/**
 * The pull spinner shows for her own pull only, so a quiet refresh in the
 * background (RAPP-1013) never flashes it.
 */
export function usePullRefresh(refresh: () => Promise<unknown>): {
  readonly isPulling: boolean;
  readonly onRefresh: () => void;
} {
  const [isPulling, setIsPulling] = useState(false);
  const onRefresh = useCallback(() => {
    setIsPulling(true);
    void refresh().finally(() => setIsPulling(false));
  }, [refresh]);
  return { isPulling, onRefresh };
}
