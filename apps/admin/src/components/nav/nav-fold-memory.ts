/**
 * Which folds of the staff menu are open, held in memory for the life of the
 * page (RAPP-1017). A reload starts over: every fold is closed except the ones
 * on the path to the current page. Kept outside React so a fold keeps its state
 * when its row unmounts, as the app's tabs do inside a closed group and every
 * fold does in the icon rail.
 */
export interface FoldMemory {
  /** The fold's state; the first read decides it from whether it holds the current page. */
  readonly isOpen: (foldKey: string, holdsActive: boolean) => boolean;
  readonly setOpen: (foldKey: string, isOpen: boolean) => void;
  /**
   * Records whether the fold holds the current page and opens it when it starts
   * to; returns its state. Remembered across unmounts, so a fold closed by hand
   * on the current page stays closed when its row mounts again.
   */
  readonly followActive: (foldKey: string, holdsActive: boolean) => boolean;
}

export function createFoldMemory(): FoldMemory {
  const openByKey = new Map<string, boolean>();
  const heldActiveByKey = new Map<string, boolean>();
  const isOpen = (foldKey: string, holdsActive: boolean) => {
    const remembered = openByKey.get(foldKey);
    if (remembered !== undefined) return remembered;
    openByKey.set(foldKey, holdsActive);
    heldActiveByKey.set(foldKey, holdsActive);
    return holdsActive;
  };
  return {
    isOpen,
    setOpen: (foldKey, open) => {
      openByKey.set(foldKey, open);
    },
    followActive: (foldKey, holdsActive) => {
      const wasActive = heldActiveByKey.get(foldKey) ?? false;
      heldActiveByKey.set(foldKey, holdsActive);
      if (holdsActive && !wasActive) openByKey.set(foldKey, true);
      return isOpen(foldKey, holdsActive);
    },
  };
}

export const staffNavFolds = createFoldMemory();

// RAPP-702 kept the folds in the browser; that stale list goes once on load.
if (typeof window !== 'undefined') {
  try {
    window.localStorage.removeItem('ramassa.staff-nav.folded');
  } catch {
    // A blocked store holds nothing that is read any more.
  }
}
