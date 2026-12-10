/** The Ultrahack logo: the app mark and the name. */
export function Wordmark() {
  return (
    <span className="inline-flex items-center gap-2.25">
      <svg className="size-6 shrink-0" viewBox="0 0 156 156" aria-hidden="true">
        <rect x="7.5" y="7.5" width="141" height="141" fill="none" stroke="currentColor" strokeWidth={15} />
        <rect x="80" y="0" width="76" height="76" fill="currentColor" />
      </svg>
      <span className="font-heading text-wordmark font-normal tracking-tight">Ultrahack</span>
    </span>
  );
}
