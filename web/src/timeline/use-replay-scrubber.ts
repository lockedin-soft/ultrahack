import { useRef, useState } from 'react';

/** Preview pointer motion locally. Only a committed position moves the shared clock. */
export function useReplayScrubber(time: number, seek: (time: number) => void, pause?: () => void) {
  const dragging = useRef(false);
  const [preview, setPreview] = useState<number>();

  function endDrag() {
    dragging.current = false;
    setPreview(undefined);
  }

  return {
    time: preview ?? time,
    handlers: {
      onPointerDown: () => {
        dragging.current = true;
        pause?.();
      },
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
      onLostPointerCapture: endDrag,
      onValueChange: ([next]: number[]) => {
        if (dragging.current) setPreview(next);
      },
      onValueCommit: ([next]: number[]) => seek(next),
    },
  };
}
