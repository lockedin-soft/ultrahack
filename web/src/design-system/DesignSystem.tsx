import { Component, lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { CheckIcon, CopyIcon, SearchIcon } from 'lucide-react';
import { Wordmark } from '@/app/icons';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { examples } from './examples';
import { foundations } from './foundations';

/**
 * Design system reference. It shows the foundations (tokens) and every
 * component in src/components/ui, with a live preview and the code to use it.
 * Layout follows the shadcn/ui docs: a sidebar, a page per entry, a preview and a code tab.
 */

export type DocEntry = {
  slug: string;
  title: string;
  description: ReactNode;
  /** Sections of the page. A section has an optional live preview and code. */
  sections: { title?: string; description?: ReactNode; preview?: ReactNode; code?: string; body?: ReactNode }[];
};

const groups: { title: string; entries: DocEntry[] }[] = [
  { title: 'Foundations', entries: foundations },
  { title: 'Components', entries: [...examples].sort((a, b) => a.title.localeCompare(b.title)) },
];
const all = groups.flatMap((g) => g.entries);

export const DS_HASH = '#/design-system';
const directionsHash = `${DS_HASH}/component-directions`;
const ComponentDirections = import.meta.env.DEV
  ? lazy(() => import('./ComponentDirections').then(({ ComponentDirections }) => ({ default: ComponentDirections })))
  : null;

function slugFromHash(hash: string) {
  const rest = hash.slice(DS_HASH.length).replace(/^\//, '');
  return all.some((e) => e.slug === rest) ? rest : all[0].slug;
}

export function DesignSystem() {
  const [hash, setHash] = useState(() => window.location.hash);
  const [path, query] = hash.split('?', 2);
  const slug = slugFromHash(path);
  const [filter, setFilter] = useState('');
  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => { document.getElementById('ds-main')?.scrollTo({ top: 0 }); }, [slug]);

  const entry = all.find((e) => e.slug === slug) ?? all[0];
  const index = all.indexOf(entry);
  const prev = all[index - 1];
  const next = all[index + 1];
  const shown = useMemo(() => groups.map((g) => ({
    ...g, entries: g.entries.filter((e) => e.title.toLowerCase().includes(filter.trim().toLowerCase())),
  })), [filter]);

  if (ComponentDirections && path === directionsHash) {
    return (
      <Suspense fallback={<p role="status" className="p-4 text-sm text-text-secondary">Loading design studies…</p>}>
        <ComponentDirections system={new URLSearchParams(query).get('system')} />
      </Suspense>
    );
  }

  return (
    <div className="flex h-full flex-col bg-background text-foreground">
      <header className="flex h-13 shrink-0 items-center gap-3 border-b border-border px-4">
        <Wordmark />
        <span className="truncate text-sm font-semibold text-muted-foreground">Design system</span>
        <div className="ml-auto flex items-center gap-3">
          {ComponentDirections && <Button asChild variant="ghost" size="sm"><a href={directionsHash}>Design system studies</a></Button>}
          <span className="hidden text-xs whitespace-nowrap text-muted-foreground narrow:inline">{all.length - foundations.length} components</span>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <nav aria-label="Design system" className="hidden w-60 shrink-0 overflow-y-auto border-r border-border p-3 narrow:block">
          <InputGroup className="mb-3">
            <InputGroupAddon><SearchIcon /></InputGroupAddon>
            <InputGroupInput value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter…" aria-label="Filter entries" />
          </InputGroup>
          {shown.map((g) => g.entries.length > 0 && (
            <div key={g.title} className="mb-4">
              <div className="mb-1 px-2 text-2xs leading-row-sm font-bold tracking-wide uppercase text-muted-foreground">{g.title}</div>
              <ul>
                {g.entries.map((e) => (
                  <li key={e.slug}>
                    <a href={`${DS_HASH}/${e.slug}`} aria-current={e.slug === entry.slug ? 'page' : undefined}
                      className={cn('block rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground',
                        e.slug === entry.slug && 'bg-secondary font-medium text-foreground')}>
                      {e.title}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <main id="ds-main" className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl px-4 py-8 narrow:px-8">
            <Select value={entry.slug} onValueChange={(v) => { window.location.hash = `${DS_HASH}/${v}`; }}>
              <SelectTrigger aria-label="Go to entry" className="mb-6 w-full narrow:hidden"><SelectValue /></SelectTrigger>
              <SelectContent>
                {groups.map((g) => (
                  <SelectGroup key={g.title}>
                    <SelectLabel>{g.title}</SelectLabel>
                    {g.entries.map((e) => <SelectItem key={e.slug} value={e.slug}>{e.title}</SelectItem>)}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
            <div className="mb-2 text-2xs leading-row-sm font-bold tracking-wide uppercase text-muted-foreground">{foundations.includes(entry) ? 'Foundations' : 'Components'}</div>
            <h1 className="text-display font-normal tracking-tighter">{entry.title}</h1>
            <p className="mt-2 text-base text-muted-foreground">{entry.description}</p>
            {entry.sections.map((s, i) => (
              <section key={i} className="mt-10">
                {s.title && <h2 className="mb-2 border-b border-border pb-2 text-xl font-normal tracking-tight">{s.title}</h2>}
                {s.description && <div className="mb-4 text-sm leading-relaxed text-muted-foreground">{s.description}</div>}
                {s.body}
                {(s.preview || s.code) && <Example preview={s.preview} code={s.code} />}
              </section>
            ))}
            <div className="mt-14 flex justify-between gap-4 border-t border-border pt-6 text-sm">
              {prev ? <a href={`${DS_HASH}/${prev.slug}`} className="text-muted-foreground hover:text-foreground">← {prev.title}</a> : <span />}
              {next ? <a href={`${DS_HASH}/${next.slug}`} className="text-muted-foreground hover:text-foreground">{next.title} →</a> : <span />}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

/** Preview / Code tabs around one example, as in the shadcn/ui docs. */
function Example({ preview, code }: { preview?: ReactNode; code?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    if (!code) return;
    void navigator.clipboard?.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  };
  return (
    <Tabs defaultValue={preview ? 'preview' : 'code'}>
      <TabsList variant="line">
        {preview && <TabsTrigger value="preview">Preview</TabsTrigger>}
        {code && <TabsTrigger value="code">Code</TabsTrigger>}
      </TabsList>
      {preview && (
        <TabsContent value="preview">
          <div className="flex min-h-48 flex-wrap items-center justify-center gap-3 rounded-lg border border-border bg-card p-8"><PreviewBoundary>{preview}</PreviewBoundary></div>
        </TabsContent>
      )}
      {code && (
        <TabsContent value="code">
          <div className="relative rounded-lg border border-border bg-background">
            <Button variant="ghost" size="icon-sm" onClick={copy} aria-label="Copy code" className="absolute top-2 right-2 text-muted-foreground">
              {copied ? <CheckIcon /> : <CopyIcon />}
            </Button>
            <pre className="max-h-96 overflow-auto p-4 pr-11 text-ui leading-relaxed text-text-secondary"><code>{code}</code></pre>
          </div>
        </TabsContent>
      )}
    </Tabs>
  );
}

/** Keeps one broken example from blanking the whole reference page. */
class PreviewBoundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    return this.state.error
      ? <p role="alert" className="text-xs text-op-out">Preview failed: {this.state.error.message}</p>
      : this.props.children;
  }
}
