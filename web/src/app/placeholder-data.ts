/*
 * PLACEHOLDER DATA — not real content.
 * The app has no backend yet. These values demonstrate the app bar. The crisis and its incidents are in winter-storm/.
 * Replace them with real data when it exists. Keep components free of this file: they take everything through props.
 */
import type { Screen } from '@/navigation';

export const PLACEHOLDER = {
  replay: {
    region: 'Replay',
    play: 'Play replay',
    pause: 'Pause replay',
    seek: 'Replay time',
    end: 'End',
    speed: 'Replay speed in minutes per second',
    speedUnit: 'min/s',
    speedOption: (speed: number) => speed + ' minutes per second',
  },
  homeHref: '#/',

  screensLabel: 'Screens',
  screens: [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'map', label: 'Map' },
    { id: 'activity', label: 'Activity' },
    { id: 'settings', label: 'Settings' },
  ] satisfies Screen[],
  search: { placeholder: 'Search...', label: 'Search everything' },
  notifications: { label: 'Notifications', count: 3 },
  assistant: { label: 'Assistant', panelId: 'assistant-panel' },
  live: { liveLabel: 'Live', offLabel: 'Not live' },

  user: {
    name: 'Alex Doe',
    triggerLabel: 'Open the user menu',
    menuLabel: 'User menu',
    items: [
      { id: 'profile', label: 'Profile' },
      { id: 'preferences', label: 'Preferences' },
      { id: 'sign-out', label: 'Sign out', separatorBefore: true },
    ],
  },
};
