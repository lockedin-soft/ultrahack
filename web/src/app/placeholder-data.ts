/*
 * PLACEHOLDER DATA — not real content.
 * The app has no backend yet. These values demonstrate the app bar and chat. The crisis and its incidents are in winter-storm/.
 * Replace them with real data when it exists. Keep components free of this file: they take everything through props.
 */
import type { ChatAnswer } from '@/chat/ChatPanel';
import type { Screen } from '@/navigation';

// Demo snapshot from the winter storm exercise's crisis logging workbook.
const chatSources = {
  crossing: { time: '16:08', label: 'Crisis logging · 380-141 Nevele · CCNO patrol report' },
  earthing: { time: '16:57', label: 'Crisis logging · 380-141 Nevele · CCNO' },
  icing: { time: '16:02', label: 'Crisis logging · SUD Bastogne 220 kV · CC-Sud technician report' },
  heaters: { time: '17:30', label: 'Crisis logging · SUD Bastogne 220 kV · CC-Sud' },
};

async function mockChatAnswer(question: string, signal: AbortSignal): Promise<ChatAnswer> {
  await new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, 750);
    function abort() {
      window.clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener('abort', abort, { once: true });
  });

  if (/what changed|latest|updates?/i.test(question)) {
    return { sources: chatSources, sentences: [
      { text: 'At 16:57 the Nevele–Waarschoot line was earthed at both ends, and firefighters could begin extinguishing the vehicle fire.', refs: ['earthing'] },
      { text: 'At 17:30 two fire brigade heat guns were in service at Bastogne.', refs: ['heaters'] },
    ] };
  }
  if (/nevele|waarschoot|380[.-]141|e40/i.test(question)) {
    return { sources: chatSources, sentences: [
      { text: 'A patrol found the downed conductor at the E40 crossing, 1.8 km from Nevele.', refs: ['crossing'] },
      { text: 'The line was earthed at both ends at 16:57.', refs: ['earthing'] },
    ] };
  }
  if (/bastogne|disconnectors?|heat guns?/i.test(question)) {
    return { sources: chatSources, sentences: [
      { text: 'A technician reported 3 cm of ice on the 220 kV disconnectors at Bastogne.', refs: ['icing'] },
      { text: 'Two fire brigade heat guns were in service by 17:30.', refs: ['heaters'] },
    ] };
  }
  return { sources: {}, sentences: [
    { text: 'I don’t have a demo answer for that question. Ask about Nevele, Bastogne, or the latest changes.', refs: [] },
  ] };
}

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
  assistant: {
    label: 'Assistant',
    panelId: 'assistant-panel',
    chat: {
      labels: {
        title: 'Ask Assistant',
        close: 'Close Assistant',
        conversation: 'Conversation',
        intro: 'Ask about the winter storm or a grid asset. Demo answers use the exercise log through 17:45 and show their sources.',
        suggestions: 'Suggested questions',
        input: 'Question',
        placeholder: 'Ask a question...',
        send: 'Send question',
        loading: 'Reading the exercise log…',
        error: 'Could not answer. Try again.',
        sources: 'Sources',
      },
      suggestions: ['What do we know about Nevele?', 'What happened at Bastogne?', 'What changed?'],
      onAsk: mockChatAnswer,
    },
  },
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
