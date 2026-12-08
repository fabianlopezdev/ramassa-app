/**
 * Pulling down on Ajuda asks again for everything the tab shows: the service
 * categories, the guides with their categories, the base documents and what is
 * new for her. Ajuda is one scrolling page whose header stays while the part
 * under it changes with the switch (RAPP-977), so the page owns the one
 * refresh, and a view's "try again" button asks for the same.
 */
import { isNetworkStateOnline } from '@/lib/network-status';
import { usePlayerKnowledgeArticles, usePlayerKnowledgeCategories } from '@/lib/player-knowledge';
import { usePlayerServiceCategories } from '@/lib/player-services';
import { usePullRefresh } from '@/lib/use-pull-refresh';
import { useTabNews } from '@/lib/use-tab-news';
import { useNetworkState } from 'expo-network';
import { useCallback } from 'react';

export function useAjudaRefresh(): {
  /** Her pull, and a view's "try again": shows the spinner until it is done. */
  readonly refresh: () => void;
  readonly isRefreshing: boolean;
  /** The same reads with no spinner, for the open tab's own refresh (RAPP-1013). */
  readonly quietRefresh: () => Promise<unknown>;
} {
  const isOnline = isNetworkStateOnline(useNetworkState());
  const { refetch: refetchServiceCategories } = usePlayerServiceCategories();
  const { refetch: refetchGuideCategories } = usePlayerKnowledgeCategories();
  const { refetch: refetchArticles } = usePlayerKnowledgeArticles();
  const { refetch: refetchNews } = useTabNews();
  const quietRefresh = useCallback(
    () =>
      Promise.all([
        refetchServiceCategories(),
        refetchGuideCategories(),
        refetchArticles(),
        refetchNews(),
      ]),
    [refetchArticles, refetchGuideCategories, refetchNews, refetchServiceCategories],
  );
  // The spinner follows her pull only, so the quiet refresh never flashes it.
  const { isPulling, onRefresh } = usePullRefresh(quietRefresh);
  return { refresh: onRefresh, isRefreshing: isPulling && isOnline, quietRefresh };
}
