import { Layers3Icon } from 'lucide-react';

/** The Ultrahack logo: the app mark and the name. */
export function Wordmark() {
  return (
    <span className="inline-flex items-center gap-2.25">
      <Layers3Icon className="size-6 shrink-0" aria-hidden="true" />
      <span className="font-heading text-wordmark font-normal tracking-tight">Ultrahack</span>
    </span>
  );
}
