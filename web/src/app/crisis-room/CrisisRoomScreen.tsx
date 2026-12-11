import { useEffect, useMemo, useState } from 'react';
import { CrisisRoom } from './CrisisRoom';
import { getMockSource } from './data/mock-source';

const mockState = () => new URLSearchParams(window.location.hash.split('?')[1]).get('mock');

/** The #/crisis-room route. #/crisis-room?mock=empty, ?mock=loading or ?mock=error shows those states. */
export function CrisisRoomScreen() {
  const [state, setState] = useState(mockState);
  useEffect(() => {
    const onHash = () => setState(mockState());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const source = useMemo(() => getMockSource(state), [state]);
  return <CrisisRoom source={source} />;
}
