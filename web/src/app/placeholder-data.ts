/*
 * PLACEHOLDER DATA — not real content.
 * The app has no backend yet. These neutral values only show the app bar and let every state be clicked.
 * Replace them with real data when it exists. Keep components free of this file: they take everything through props.
 */
import { CircleDotIcon, HistoryIcon, RadioIcon } from 'lucide-react';
import type { ContextOption, Screen } from '@/navigation';

export const PLACEHOLDER = {
  productName: 'Ultrahack',
  homeHref: '#/',

  screensLabel: 'Screens',
  screens: [
    { id: 'overview', label: 'Overview' },
    { id: 'activity', label: 'Activity' },
    { id: 'settings', label: 'Settings' },
  ] satisfies Screen[],
  /** The screen where the bar floats over full-bleed content and shows the live status. */
  floatingScreen: 'overview',

  context: {
    menuLabel: 'Data view',
    primary: { id: 'live', label: 'Live data', icon: RadioIcon } satisfies ContextOption,
    secondary: { id: 'recorded', label: 'Recorded session', icon: HistoryIcon } satisfies ContextOption,
    items: [
      { id: 'item-1', label: 'Sample item one', icon: CircleDotIcon },
      { id: 'item-2', label: 'Sample item two with a longer title that wraps in the menu', icon: CircleDotIcon },
      { id: 'item-3', label: 'Sample item three', icon: CircleDotIcon },
    ] satisfies ContextOption[],
  },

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
