/* Typed access to the winter storm sources. Regenerate the JSON with scripts/build_winter_storm_sources.py. */
import data from './sources.generated.json';

export type SourceRow = { time: string; cell: string | null; status: string | null; text: string; action: string | null; hidden: boolean; row: number };
export type SourceMessage = {
  time: string;
  kind: 'chat' | 'call' | 'email' | 'transcript' | 'note' | 'social' | 'press';
  channel: string;
  sender: string;
  text: string;
  lang: 'en' | 'nl' | 'fr';
  file: string;
  /** Who received it, with their role or organisation (calls and e-mails). */
  to?: string;
  /** The sender's role and organisation (calls). */
  role?: string;
};
export type SourceRelease = { time: string; status: 'published' | 'draft'; lang: 'en' | 'nl' | 'fr'; title: string; text: string; file: string };

export const TABS = data.tabs as Record<string, { colour: string | null; rows: SourceRow[] }>;
export const ACTIES = data.acties as { time: string; text: string; status: string; who: string }[];
export const MESSAGES = data.messages as SourceMessage[];
export const RELEASES = data.releases as SourceRelease[];
export const ROSTER = data.roster as { name: string; role: string; team: string; organisation: string }[];
