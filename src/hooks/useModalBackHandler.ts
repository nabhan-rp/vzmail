import { useEffect, useRef, useState } from 'react';

interface ModalStackEntry {
  id: string;
  onClose: () => void;
  disabled: boolean;
  pushedHistory: boolean;
  closedByPopState: boolean;
}

const modalStack: ModalStackEntry[] = [];
const consumedPopStateEvents = new WeakSet<PopStateEvent>();

let listenerAttached = false;
let pendingProgrammaticBacks = 0;
let modalCounter = 0;

let bodyScrollLockCount = 0;
let savedBodyOverflow = '';

function acquireBodyScrollLock(): void {
  if (typeof document === 'undefined') return;
  if (bodyScrollLockCount === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  bodyScrollLockCount += 1;
}

function releaseBodyScrollLock(): void {
  if (typeof document === 'undefined') return;
  if (bodyScrollLockCount <= 0) return;
  bodyScrollLockCount -= 1;
  if (bodyScrollLockCount === 0) {
    document.body.style.overflow = savedBodyOverflow;
  }
}

function handleCapturePopState(event: PopStateEvent): void {
  // 1. Ignore synthetic history.back() triggered when a modal was closed via UI buttons
  if (pendingProgrammaticBacks > 0) {
    pendingProgrammaticBacks -= 1;
    consumedPopStateEvents.add(event);
    return;
  }

  // 2. If any modal/drawer is open, intercept Back and close ONLY the topmost entry
  if (modalStack.length === 0) return;

  const topEntry = modalStack[modalStack.length - 1];
  consumedPopStateEvents.add(event);

  if (topEntry.disabled) {
    // Modal is currently busy (e.g. saving). Re-push guard entry so Back cannot abort mid-save.
    try {
      const currentState =
        window.history.state && typeof window.history.state === 'object'
          ? window.history.state
          : {};
      window.history.pushState(
        { ...currentState, __vzModalGuard: true, __vzModalId: topEntry.id },
        '',
        window.location.href
      );
      topEntry.pushedHistory = true;
    } catch {
      // Ignore History API errors in restricted iframe sandboxes
    }
    return;
  }

  modalStack.pop();
  topEntry.closedByPopState = true;
  topEntry.onClose();
}

function ensurePopStateListener(): void {
  if (listenerAttached || typeof window === 'undefined') return;
  window.addEventListener('popstate', handleCapturePopState, true);
  listenerAttached = true;
}

/**
 * Returns true if the given PopStateEvent was already handled by closing
 * (or cleaning up) an open modal/drawer, so top-level app routing should ignore it.
 */
export function wasPopStateConsumedByModal(event: PopStateEvent): boolean {
  return consumedPopStateEvents.has(event);
}

export interface UseModalBackHandlerOptions {
  /** Whether the modal/drawer is currently open */
  isOpen: boolean;
  /** Callback to close the modal/drawer */
  onClose: () => void;
  /** Prevent closing while a critical async action (e.g. saving) is in flight */
  disabled?: boolean;
  /** Lock document.body scroll while open (default: true) */
  lockBodyScroll?: boolean;
  /** Optional debug/identifier label */
  id?: string;
}

/**
 * Coordinates mobile hardware/gesture Back button (PWA & browser) and body scroll locking
 * across all modals and drawers in VZ Links & VZ Mail using a centralized LIFO stack.
 */
export function useModalBackHandler({
  isOpen,
  onClose,
  disabled = false,
  lockBodyScroll = true,
  id,
}: UseModalBackHandlerOptions): void {
  const onCloseRef = useRef(onClose);
  const disabledRef = useRef(disabled);
  const entryRef = useRef<ModalStackEntry | null>(null);

  onCloseRef.current = onClose;
  disabledRef.current = disabled;

  useEffect(() => {
    if (entryRef.current) {
      entryRef.current.disabled = disabled;
    }
  }, [disabled]);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;

    ensurePopStateListener();

    modalCounter += 1;
    const entryId = `${id || 'modal'}-${modalCounter}`;
    const entry: ModalStackEntry = {
      id: entryId,
      onClose: () => onCloseRef.current(),
      disabled: disabledRef.current,
      pushedHistory: false,
      closedByPopState: false,
    };

    entryRef.current = entry;
    modalStack.push(entry);

    if (lockBodyScroll) {
      acquireBodyScrollLock();
    }

    try {
      const currentState =
        window.history.state && typeof window.history.state === 'object'
          ? window.history.state
          : {};
      window.history.pushState(
        { ...currentState, __vzModalGuard: true, __vzModalId: entryId },
        '',
        window.location.href
      );
      entry.pushedHistory = true;
    } catch {
      entry.pushedHistory = false;
    }

    return () => {
      entryRef.current = null;
      const idx = modalStack.lastIndexOf(entry);
      if (idx !== -1) {
        modalStack.splice(idx, 1);
      }

      if (lockBodyScroll) {
        releaseBodyScrollLock();
      }

      // If closed via UI button/Escape/save instead of hardware Back, clean up our guard entry
      if (entry.pushedHistory && !entry.closedByPopState) {
        try {
          const st = window.history.state as
            | { __vzModalGuard?: boolean; __vzModalId?: string }
            | null;
          if (st && st.__vzModalGuard) {
            pendingProgrammaticBacks += 1;
            window.history.back();
          }
        } catch {
          // Ignore History API errors
        }
      }
    };
  }, [isOpen, lockBodyScroll, id]);
}

/**
 * Tracks the real visible viewport height (accounting for mobile PWA virtual keyboards
 * via window.visualViewport) so bottom sheets keep headers and Save bars visible at all times.
 */
export function useVisualViewportHeight(active: boolean): number | null {
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);

  useEffect(() => {
    if (!active || typeof window === 'undefined') {
      setViewportHeight(null);
      return;
    }

    const updateHeight = () => {
      const vvHeight = window.visualViewport?.height;
      const measured =
        typeof vvHeight === 'number' && vvHeight > 0
          ? Math.round(vvHeight)
          : window.innerHeight;
      setViewportHeight(measured);
    };

    updateHeight();

    const vv = window.visualViewport;
    vv?.addEventListener('resize', updateHeight);
    vv?.addEventListener('scroll', updateHeight);
    window.addEventListener('resize', updateHeight);
    window.addEventListener('orientationchange', updateHeight);

    return () => {
      vv?.removeEventListener('resize', updateHeight);
      vv?.removeEventListener('scroll', updateHeight);
      window.removeEventListener('resize', updateHeight);
      window.removeEventListener('orientationchange', updateHeight);
    };
  }, [active]);

  return viewportHeight;
}
