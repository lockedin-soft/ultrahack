import { useEffect, useRef, useState } from 'react';
import { Tv } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Tip } from '@/navigation/Tip';
import type { WallPicture, WallSource } from './model';
import { mockWallSource } from './mock-source';
import { WallPictureView } from './WallPicture';

const label = 'Open wall mode';

/** Opens the crisis’s common operating picture without changing the operator’s current screen. */
export function WallMode({ now, playing, speed, source = mockWallSource }: {
  now: number; playing: boolean; speed: number; source?: WallSource;
}) {
  const [open, setOpen] = useState(false);
  const [picture, setPicture] = useState<WallPicture>();
  const [failed, setFailed] = useState(false);
  const requested = useRef(false);
  const ownsFullscreen = useRef(false);
  const entry = useRef<HTMLButtonElement>(null);
  const minute = Math.floor(now / 60);

  useEffect(() => {
    if (!open) return;
    let active = true;
    source.snapshot(minute * 60).then(
      (next) => {
        if (!active) return;
        setPicture(next);
        setFailed(false);
      },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [open, minute, source]);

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
    <Tip label={label}>
      <DialogTrigger asChild>
        <Button ref={entry} variant="outline" size="icon-lg" aria-label={label}><Tv /></Button>
      </DialogTrigger>
    </Tip>
    <DialogContent variant="fullscreen" className="full:overflow-hidden" aria-describedby={undefined}
      showCloseButton={false} onCloseAutoFocus={(event) => {
        event.preventDefault();
        entry.current?.focus({ preventScroll: true });
      }}>
      {picture && !failed
        ? <WallPictureView picture={picture} state={playing ? (speed === 1 ? 'Running' : 'Replaying') : 'Paused'} />
        : <div className="flex items-center justify-between gap-4 p-4">
          <DialogTitle>{failed ? 'Wall picture unavailable' : 'Loading wall mode…'}</DialogTitle>
          <DialogClose asChild><Button variant="outline">Exit</Button></DialogClose>
        </div>}
    </DialogContent>
  </Dialog>;
}
