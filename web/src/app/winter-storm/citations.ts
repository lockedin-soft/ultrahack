import index from './document-index.generated.json';
import { MESSAGES, RELEASES, TABS, type SourceRow } from './sources';
import type { SourceKind } from '@/incident/model';

export type SourceCitation = {
  label: string;
  at: string;
  visibleThrough?: string;
  path?: string;
  recordId?: string;
  locator?: string;
  quote?: string;
  reporter?: string;
};

const exerciseFolder = 'SYN-2027-S1_Winter_storm_icing';
const workbook = 'logging/Crisis_Logging_SYN-2027-S1.xlsx';

type SourceEntry = {
  id: string | number;
  at: string;
  by?: string;
  to?: string;
  text: string;
};

function exerciseSourcePath(path: string | undefined) {
  const datasetPrefix = 'data/1_dataset_for_teams/';
  const relative = path?.startsWith(datasetPrefix) ? path.slice(datasetPrefix.length) : path;
  return relative?.startsWith(`${exerciseFolder}/`) ? relative.slice(exerciseFolder.length + 1) : relative;
}

const sourceKinds: Partial<Record<string, SourceKind>> = {
  logging: 'log', teams: 'chat', whatsapp: 'chat', calls: 'call', email: 'email',
  transcripts: 'transcript', notes: 'note', social: 'social', press: 'press',
};

export function replaySourceKind(path: string | undefined) {
  const folder = exerciseSourcePath(path)?.split('/')[0];
  return folder && Object.hasOwn(sourceKinds, folder) ? sourceKinds[folder] : undefined;
}

const messagesByFile = new Map<string, (typeof MESSAGES)[number][]>();
for (const message of MESSAGES) {
  const messages = messagesByFile.get(message.file) ?? [];
  messages.push(message);
  messagesByFile.set(message.file, messages);
}
const releasesByFile = new Map(RELEASES.map((release) => [release.file, release]));
const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();
const sourceRecords = index.records as Record<string, (string | number)[]>;

export function resolveSourceLocation(citation: Pick<SourceCitation, 'path' | 'recordId' | 'locator'>) {
  const record = citation.recordId && Object.hasOwn(sourceRecords, citation.recordId) ? sourceRecords[citation.recordId] : undefined;
  const path = exerciseSourcePath(citation.path) ?? (typeof record?.[0] === 'number' ? index.paths[record[0]] : undefined);
  const locator = citation.locator ?? (typeof record?.[1] === 'string' ? record[1] : undefined);
  return { path, locator };
}

export function readSourceDocument(citation: SourceCitation) {
  const { path, locator } = resolveSourceLocation(citation);
  const filename = path?.split('/').at(-1);
  const messages = path ? messagesByFile.get(path) : undefined;
  const release = path ? releasesByFile.get(path) : undefined;
  const cutoff = citation.visibleThrough ?? citation.at;
  let title = filename ?? citation.label;
  let location: string | undefined;
  let selected: SourceEntry['id'] | undefined;
  let entries: SourceEntry[] = [];
  let sheet: { name: string; rows: SourceRow[] } | undefined;

  if (path === workbook) {
    const position = /^'((?:[^']|'')+)'!\$?[A-Z]*\$?(\d+)(?::.*)?$/.exec(locator ?? '');
    const tab = position?.[1].replaceAll("''", "'");
    if (tab && Object.hasOwn(TABS, tab)) {
      title = 'Crisis logging workbook';
      selected = Number(position?.[2]);
      location = `${tab}, row ${selected}`;
      sheet = { name: tab, rows: TABS[tab].rows.filter(({ time, hidden }) => time && time <= cutoff && !hidden) };
      entries = sheet.rows.map((row) => ({
        id: row.row, at: row.time, by: row.cell ?? undefined,
        text: [row.text, row.action].filter(Boolean).join('\n'),
      }));
    }
  } else if (messages?.length) {
    title = messages[0].channel.startsWith('E-mail · ') ? messages[0].channel.slice('E-mail · '.length) : messages[0].channel;
    entries = messages.map((message, index) => ({
      id: index, at: message.time, by: message.sender, to: message.to, text: message.text,
    }));
  } else if (release) {
    title = release.title;
    entries = [{ id: release.file, at: release.time, text: release.text }];
  }

  // A chat export or workbook can contain updates from later in the exercise.
  const visible = entries.filter(({ at, text }) => at && at <= cutoff && text.trim()).reverse();
  if (selected === undefined && citation.quote) {
    const quote = normalize(citation.quote);
    const matches = quote ? visible.filter(({ text }) => normalize(text).includes(quote)) : [];
    if (matches.length === 1) selected = matches[0].id;
  }
  const citedEntry = visible.find(({ id }) => id === selected);
  return { title, filename, path, locator, location, citedEntry, entries: visible, sheet };
}
