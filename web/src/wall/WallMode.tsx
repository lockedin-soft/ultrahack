import { useEffect, useRef, useState } from 'react';
import { Tv } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Tip } from '@/navigation/Tip';
import type { WallPicture, WallSource } from './model';
import type { WallPictureView } from './WallPicture';

const label = 'Open wall mode';

/** Opens the crisis’s common operating picture without changing the operator’s current screen. */
export function WallMode({ now, playing, speed, source }: {
  now: number; playing: boolean; speed: number; source?: WallSource;
}) {
  const [open, setOpen] = useState(false);
  const [picture, setPicture] = useState<WallPicture>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [View, setView] = useState<typeof WallPictureView>();
  const requested = useRef(false);
  const ownsFullscreen = useRef(false);
  const entry = useRef<HTMLButtonElement>(null);
  const minute = Math.floor(now / 60);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const wallSource = source ? Promise.resolve(source) : import('./mock-source').then((module) => module.mockWallSource);
    Promise.all([
      import('./WallPicture'),
      wallSource.then((adapter) => adapter.snapshot(minute * 60)),
    ]).then(
      ([module, next]) => {
        if (!active) return;
        setView(() => module.WallPictureView);
        setPicture(next);
        setFailed(false);
      },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [open, minute, source, attempt]);

  useEffect(() => {
    function fullscreenChanged() {
      if (ownsFullscreen.current && !document.fullscreenElement) {
        ownsFullscreen.current = false;
        requested.current = false;
        setOpen(false);
        setPicture(undefined);
        setFailed(false);
      }
    }
    document.addEventListener('fullscreenchange', fullscreenChanged);
    return () => document.removeEventListener('fullscreenchange', fullscreenChanged);
  }, []);

  function toggle(next: boolean) {
    requested.current = next;
    setOpen(next);
    if (!next) {
      setPicture(undefined);
      setFailed(false);
      if (ownsFullscreen.current && document.fullscreenElement) {
        ownsFullscreen.current = false;
        void document.exitFullscreen().catch(() => undefined);
      }
      return;
    }

    if (document.fullscreenElement || !document.documentElement.requestFullscreen) return;
    void document.documentElement.requestFullscreen().then(() => {
      if (!requested.current) {
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
        return;
      }
      ownsFullscreen.current = true;
    }, () => undefined);
  }

  return <Dialog open={open} onOpenChange={toggle}>
    <Tip label={label} description="Follows the crisis clock">
      <DialogTrigger asChild>
        <Button ref={entry} variant="outline" size="xl" aria-label={label}><Tv /></Button>
      </DialogTrigger>
    </Tip>
    <DialogContent variant="fullscreen" aria-describedby={undefined}
      showCloseButton={false} onCloseAutoFocus={(event) => {
        event.preventDefault();
        entry.current?.focus({ preventScroll: true });
      }}>
      {picture && View && !failed
        ? <View picture={picture} state={picture.now === picture.scenario.end ? 'Replay complete' : playing ? (speed === 1 ? 'Running' : 'Replaying') : 'Paused'} />
        : <div className="flex items-center justify-between gap-4 p-4">
          <DialogTitle>{failed ? 'Wall picture unavailable' : 'Loading wall mode…'}</DialogTitle>
          <div className="flex items-center gap-2">
            {failed && <Button onClick={() => { setFailed(false); setAttempt((value) => value + 1); }}>Retry</Button>}
            <DialogClose asChild><Button variant="outline" size="xl">Exit</Button></DialogClose>
          </div>
        </div>}
    </DialogContent>
  </Dialog>;
}
