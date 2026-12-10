/** Keep browser state separate when another workspace is mounted on the same origin. */
export function storageKey(name: string) {
  const base = import.meta.env.BASE_URL;
  return base === '/' ? name : `${base}:${name}`;
}
