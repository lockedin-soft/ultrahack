import { CircleAlert, LoaderCircle, RotateCw } from 'lucide-react';
import { Wordmark } from '@/app/icons';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

type SignInState =
  | { kind: 'loading'; message: string }
  | { kind: 'google'; onSignIn: () => void; opening: boolean; error?: string }
  | { kind: 'retry'; onRetry: () => void; error: string };

export function SignIn({ state }: { state: SignInState }) {
  const status = state.kind === 'loading' ? state.message
    : state.kind === 'google' && state.opening ? 'Opening Google…' : null;

  return (
    <div className="mx-auto flex min-h-dvh max-w-6xl flex-col px-6 narrow:px-8 compact:px-10">
      <header className="flex min-h-16 items-center border-b compact:min-h-20">
        <Wordmark />
      </header>

      <main className="grid content-start gap-10 pt-10 pb-8 narrow:flex-1 narrow:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] narrow:content-center narrow:items-center narrow:py-12 compact:gap-20">
        <section aria-labelledby="sign-in-title" className="min-w-0">
          <h1 id="sign-in-title" className="font-display text-display font-medium wrap-break-word narrow:text-counter">
            Grid crisis response
          </h1>
          <p className="mt-3 max-w-xs text-base text-pretty text-text-secondary narrow:mt-4">
            Sign in to the workspace for grid incidents and scenario replay.
          </p>

          <div className="mt-6 grid max-w-sm justify-items-start gap-3 narrow:mt-8">
            {state.kind === 'google' && (
              <Button type="button" className="border-0 p-0 hover:bg-transparent hover:opacity-90"
                variant="ghost" size="xl" disabled={state.opening} onClick={state.onSignIn}>
                {/* Google's pre-approved dark web sign-in button. */}
                <img src={`${import.meta.env.BASE_URL}google-sign-in-dark.png`} width={540} height={120}
                  alt="Sign in with Google" className="h-full w-auto" />
              </Button>
            )}
            <div role="status" className={status ? 'flex min-h-11 items-center gap-2 text-sm text-text-secondary' : 'sr-only'}>
              {status && <><LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />{status}</>}
            </div>
            {state.kind !== 'loading' && state.error && (
              <Alert variant="destructive">
                <CircleAlert aria-hidden="true" />
                <AlertDescription>{state.error}</AlertDescription>
              </Alert>
            )}
            {state.kind === 'retry' && (
              <Button type="button" size="xl" onClick={state.onRetry}>
                <RotateCw aria-hidden="true" />
                Try again
              </Button>
            )}
          </div>
        </section>

        <figure className="min-w-0 overflow-hidden rounded-xl border bg-card">
          <img src={`${import.meta.env.BASE_URL}axiom-grid-chart.webp`} width={1200} height={960}
            alt="Belgian transmission grid, showing lines from the coast to Arlon" className="block w-full" />
          <figcaption className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-t bg-strip px-4 py-3 narrow:px-5 narrow:py-4">
            <div className="grid gap-1">
              <p className="font-heading text-base font-medium">Winter storm replay</p>
              <p className="text-xs text-text-tertiary">Synthetic scenario</p>
            </div>
            <time className="text-xs text-text-tertiary tabular-nums" dateTime="2027-01-19">19 Jan 2027</time>
          </figcaption>
        </figure>
      </main>
    </div>
  );
}
