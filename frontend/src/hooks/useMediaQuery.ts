import { useEffect, useState } from "react";

/**
 * Whether a CSS media query currently matches.
 *
 * For the handful of decisions Tailwind's breakpoints cannot make, because they
 * are about behaviour rather than styling — the Home canvas mounts a drag-and-
 * drop grid above a width and a plain stack below it, and `hidden md:block`
 * cannot express "do not mount this at all".
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(
    () => window.matchMedia?.(query).matches ?? false
  );

  useEffect(() => {
    const list = window.matchMedia(query);
    setMatches(list.matches);
    const onChange = (e: MediaQueryListEvent) => setMatches(e.matches);
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  }, [query]);

  return matches;
}
