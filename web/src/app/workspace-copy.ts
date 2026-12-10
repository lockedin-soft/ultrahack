import type { Screen } from '@/navigation';

export function workspaceScreenHref(id: string) {
  return id === 'dashboard' ? '#/' : `#/${id}`;
}

export const workspaceCopy = {
  replay: {
    region: 'Replay', play: 'Play replay', pause: 'Pause replay', seek: 'Replay time', end: 'End',
    speed: 'Replay speed in minutes per second', speedUnit: 'min/s',
    speedOption: (speed: number) => `${speed} minutes per second`,
  },
  homeHref: '#/',
  screensLabel: 'Screens',
  screens: [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'map', label: 'Map' },
    { id: 'activity', label: 'Activity' },
    { id: 'analysis', label: 'Analysis' },
    { id: 'settings', label: 'Settings' },
  ] satisfies Screen[],
  search: { placeholder: 'Search...', label: 'Search everything' },
  user: { triggerLabel: 'Open the user menu', menuLabel: 'User menu' },
  assistant: {
    title: 'Ask Assistant', close: 'Close Assistant', conversation: 'Conversation',
    intro: 'Assistant is unavailable for this replay.', suggestions: 'Suggested questions',
    input: 'Question', placeholder: 'Ask a question...', send: 'Send question',
    loading: 'Loading…', error: 'Assistant is unavailable for this replay.', sources: 'Sources',
  },
};
