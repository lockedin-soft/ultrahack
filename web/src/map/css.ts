/** Read a custom property from the root element; empty without a DOM (tests, server). */
export function cssToken(name: string): string {
  if (typeof document === 'undefined') return '';
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** A duration token (--duration-*) in ms, for animations in code. Reads "200ms" or ".2s"; else `fallback`. */
export function cssDuration(name: string, fallback: number): number {
  const m = /^(-?[\d.]+)(ms|s)$/.exec(cssToken(name));
  if (!m) return fallback;
  return parseFloat(m[1]) * (m[2] === 's' ? 1000 : 1);
}
