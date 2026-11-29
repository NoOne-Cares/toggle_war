import { useCallback, useState } from "react";

/**
 * Whether a scroller has moved off the top. Chrome floating over it shows its edge
 * only once content actually runs underneath, instead of a divider that's always there.
 */
export function useScrolled() {
  const [scrolled, setScrolled] = useState(false);
  const onScroll = useCallback((e: React.UIEvent<HTMLElement>) => {
    setScrolled(e.currentTarget.scrollTop > 2);
  }, []);
  return { scrolled, onScroll };
}
