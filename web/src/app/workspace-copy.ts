import type { Screen } from '@/navigation';

export function workspaceScreenHref(id: string, time?: number) {
  const path = id === 'dashboard' ? '#/' : `#/${id}`;
  return time === undefined ? path : `${path}?at=${Math.floor(time)}`;
}

export function isCrisisRoomRoute() {
  return window.location.hash.split('?', 1)[0] === workspaceScreenHref('crisis-room');
}

export function enterCrisisRoomFullscreen() {
  if (!document.fullscreenEnabled || document.fullscreenElement) return;
  // Call from the navigation gesture so the browser's transient activation is still available.
  void document.documentElement.requestFullscreen().then(() => {
    if (!isCrisisRoomRoute()) return document.exitFullscreen();
  }).catch(() => {
    // The wall also works in a regular browser window when fullscreen is denied.
  });
}

export function navigateWorkspaceScreen(id: string, time: number) {
  if (id === 'crisis-room') enterCrisisRoomFullscreen();
  window.location.hash = workspaceScreenHref(id, time);
}

export function workspaceReplayTime(hash: string, start: number, end: number) {
  const query = hash.split('?', 2)[1];
  const value = new URLSearchParams(query).get('at');
  if (!value?.trim()) return undefined;
  const time = Number(value);
  return time >= start && time <= end ? time : undefined;
}

export const workspaceCopy = {
  edition: 'Refined (v2)',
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
    { id: 'crisis-room', label: 'Crisis room' },
  ] satisfies Screen[],
  search: { placeholder: 'Search...', label: 'Search everything' },
  user: { triggerLabel: 'Open the user menu', menuLabel: 'User menu' },
  assistant: {
    title: 'Ask Assistant', close: 'Close Assistant', conversation: 'Conversation',
    intro: 'Ask about the crisis or generate a draft report at the current replay time.',
    suggestions: 'Suggested questions',
    reports: {
      'c-trap': 'Generate a C-trap report',
      'shift-handover': 'Generate a handover report for someone starting their shift',
    },
    input: 'Question', placeholder: 'Ask a question...', send: 'Send question',
    loading: 'Working on your request…', error: 'Could not complete the request. Try again.', sources: 'Sources',
  },
};
