import * as React from "react";

// Breakpoints are in rem, so they follow the user's font-size setting like the
// rest of the layout. 47.9375rem is just under the 48rem (md) breakpoint.
const MOBILE_QUERY = "(max-width: 47.9375rem)";
const TABLET_QUERY = "(max-width: 74.9375rem)";
// Just under the 64rem (lg) breakpoint.
const BELOW_LG_QUERY = "(max-width: 63.9375rem)";

function useMediaQuery(query: string) {
  return React.useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export function useIsMobile() {
  return useMediaQuery(MOBILE_QUERY);
}

export function useIsTablet() {
  return useMediaQuery(TABLET_QUERY);
}

export function useIsBelowLg() {
  return useMediaQuery(BELOW_LG_QUERY);
}
