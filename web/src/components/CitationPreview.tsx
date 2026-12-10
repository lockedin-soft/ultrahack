import { useEffect, useRef, useState, type ComponentProps, type ReactElement } from 'react';
import { ArrowUpRight, FileText, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { readSourceDocument, type SourceCitation } from '@/app/winter-storm/citations';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

const pdfs = import.meta.glob('../../../data/1_dataset_for_teams/SYN-2027-S1_Winter_storm_icing/eecomm/*.pdf', {
  eager: true, import: 'default', query: '?url',
}) as Record<string, string>;
const snapshotPdfs = new Map(Object.entries(pdfs).map(([path, url]) => [
  `eecomm/${path.split('/').at(-1)}`, url,
]));
const pages = import.meta.glob('../app/winter-storm/pages/*.png', {
  eager: true, import: 'default', query: '?url',
}) as Record<string, string>;
const snapshotPages = new Map(Object.entries(pages).map(([path, url]) => [path.split('/').at(-1), url]));
type SourceDocument = ReturnType<typeof readSourceDocument>;

export function CitationPreview({ citation, className, side = 'right', trigger, open, onOpenChange, onCloseAutoFocus }: {
  citation: SourceCitation;
  className?: string;
  side?: 'left' | 'right';
  trigger?: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onCloseAutoFocus?: ComponentProps<typeof SheetContent>['onCloseAutoFocus'];
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {(open === undefined || trigger) && <SheetTrigger asChild>
        {trigger ?? <Button type="button" variant="outline" size="sm" className={className}>
          <FileText aria-hidden="true" /> Preview source
        </Button>}
      </SheetTrigger>}
      <SheetContent side={side} onCloseAutoFocus={onCloseAutoFocus} className={cn('gap-0 overflow-hidden', side === 'left'
        ? 'data-[side=left]:w-full data-[side=left]:narrow:max-w-2xl'
        : 'data-[side=right]:w-full data-[side=right]:narrow:max-w-2xl')}>
        <CitationDocument citation={citation} />
      </SheetContent>
    </Sheet>
  );
}

function CitationDocument({ citation }: { citation: SourceCitation }) {
  const document = readSourceDocument(citation);
  const { title: documentTitle, filename, location, citedEntry, entries, path, locator } = document;
  const snapshot = /_(\d{2})(\d{2})\.pdf$/.exec(path ?? '');
  const snapshotAt = snapshot && `${snapshot[1]}:${snapshot[2]}`;
  const cutoff = citation.visibleThrough ?? citation.at;
  const pdf = path && snapshotAt && snapshotAt <= cutoff ? snapshotPdfs.get(path) : undefined;
  const title = pdf ? 'EECOMM situation snapshot' : documentTitle;
  const page = /^page:([1-9]\d*)\b/.exec(locator ?? '')?.[1];
  const pdfUrl = pdf && `${pdf}${page ? `#page=${page}` : ''}`;
  const pageImage = pdf ? snapshotPages.get(filename?.replace(/\.pdf$/, `-${page ?? '1'}.png`)) : undefined;
  const sourceLocation = location ?? (page ? `Page ${page}` : locator
    ?.replace(/^\/messages\/(\d+)$/, (_, offset: string) => `Message ${Number(offset) + 1}`)
    .replace(/^L(\d+)$/, 'Line $1'));
  const metadata = [citation.reporter === title ? undefined : citation.reporter, sourceLocation, citation.at].filter(Boolean).join(' · ');
  const canOpenDocument = Boolean(pdfUrl || entries.length);

  return (
    <>
      <SheetHeader className="shrink-0 flex-row items-start gap-3 border-b bg-strip p-4 pr-14 narrow:p-5 narrow:pr-14">
        <span className="grid size-9 shrink-0 place-items-center rounded-md border bg-card text-text-secondary">
          <FileText className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <SheetTitle className="text-lg leading-tight wrap-anywhere">{title}</SheetTitle>
          <SheetDescription className="mt-1 text-ui wrap-anywhere">
            {filename && filename !== title ? filename : 'Source preview'}
          </SheetDescription>
        </div>
      </SheetHeader>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
        <section aria-label="Citation" className="grid shrink-0 gap-2 border-b px-4 py-4 narrow:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">{citation.quote || citedEntry ? 'Cited passage' : 'Source details'}</h3>
            {canOpenDocument && <OriginalDocument document={document} title={title} at={cutoff}
              location={sourceLocation} pageImage={pageImage} page={page} pdfUrl={pdfUrl} />}
          </div>
          {metadata && <p className="text-ui wrap-anywhere text-text-secondary">{metadata}</p>}
          {(citation.quote || citedEntry?.text) && (
            <blockquote className="border-l border-line-strong pl-3 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap text-foreground">
              {citation.quote || citedEntry?.text}
            </blockquote>
          )}
        </section>
        {pageImage ? (
          <div className="bg-card p-4 narrow:p-5">
            <img src={pageImage} alt={`${title}, page ${page ?? '1'}`} className="mx-auto w-full max-w-3xl" />
          </div>
        ) : entries.length ? (
          <section aria-label="Source document" className="flex min-w-0 flex-1 flex-col gap-3 bg-card px-4 py-4 narrow:px-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h3 className="text-sm font-semibold">Source document</h3>
              {entries.length > 1 && <p className="text-ui text-muted-foreground">Entries through {cutoff}</p>}
            </div>
            <SourceEntries entries={entries} citedId={citedEntry?.id} />
          </section>
        ) : !pdfUrl ? (
          <p className="px-4 py-4 text-sm text-muted-foreground narrow:px-5">The source document is unavailable.</p>
        ) : null}
      </div>
    </>
  );
}

function OriginalDocument({ document, title, at, location, pageImage, page, pdfUrl }: {
  document: SourceDocument;
  title: string;
  at: string;
  location?: string;
  pageImage?: string;
  page?: string;
  pdfUrl?: string;
}) {
  const [zoomed, setZoomed] = useState(false);
  return (
    <Dialog onOpenChange={(open) => { if (!open) setZoomed(false); }}>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" size="sm"><Maximize2 aria-hidden="true" /> Open document</Button>
      </DialogTrigger>
      <DialogContent className="flex h-[calc(100dvh-(--spacing(4)))] w-[calc(100%-(--spacing(4)))] max-w-5xl flex-col gap-0 overflow-hidden p-0 narrow:h-[calc(100dvh-(--spacing(12)))] narrow:max-w-5xl">
        <DialogHeader className="shrink-0 flex-row flex-wrap items-start justify-between gap-3 border-b bg-strip p-4 pr-12 narrow:px-5 narrow:pr-12">
          <div className="grid min-w-0 gap-1">
            <DialogTitle className="text-lg leading-tight wrap-anywhere">{title}</DialogTitle>
            <DialogDescription className="text-ui wrap-anywhere">
              {[document.filename !== title ? document.filename : undefined, location, !pdfUrl && `Entries through ${at}`]
                .filter(Boolean).join(' · ')}
            </DialogDescription>
          </div>
          {pdfUrl && <div className="flex flex-wrap gap-2">
            {pageImage && <Button type="button" size="sm" variant="outline" onClick={() => setZoomed((value) => !value)}>
              {zoomed ? <><ZoomOut aria-hidden="true" /> Fit width</> : <><ZoomIn aria-hidden="true" /> Zoom in</>}
            </Button>}
            <Button asChild size="sm" variant="outline">
              <a href={pdfUrl} target="_blank" rel="noopener noreferrer">Original PDF <ArrowUpRight aria-hidden="true" /></a>
            </Button>
          </div>}
        </DialogHeader>
        <DocumentPage document={document} pageImage={pageImage} title={title} page={page} zoomed={zoomed} />
      </DialogContent>
    </Dialog>
  );
}

function DocumentPage({ document, pageImage, title, page, zoomed }: {
  document: SourceDocument;
  pageImage?: string;
  title: string;
  page?: string;
  zoomed: boolean;
}) {
  const reader = useRef<HTMLDivElement>(null);
  useEffect(() => {
    reader.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, []);

  return (
    <div ref={reader} role="region" aria-label="Document contents" tabIndex={0}
      className="min-h-0 flex-1 overflow-auto overscroll-contain bg-card focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset">
      {pageImage ? (
        <div className="p-3 narrow:p-5">
          <img src={pageImage} alt={`${title}, page ${page ?? '1'}`}
            className={cn('mx-auto', zoomed ? 'w-5xl max-w-none' : 'w-full max-w-3xl')} />
        </div>
      ) : document.sheet ? (
        <WorkbookPage sheet={document.sheet} citedId={document.citedEntry?.id} />
      ) : document.entries.length ? (
        <div className="mx-auto max-w-3xl px-4 py-3 narrow:px-5">
          <SourceEntries entries={document.entries} citedId={document.citedEntry?.id} />
        </div>
      ) : <p className="p-4 text-muted-foreground">Open the original PDF to read this page.</p>}
    </div>
  );
}

function WorkbookPage({ sheet, citedId }: { sheet: NonNullable<SourceDocument['sheet']>; citedId?: number | string }) {
  const headings = [
    { label: 'Row' }, { label: 'Time' }, { label: 'Cell', wide: true },
    { label: 'Status', wide: true }, { label: 'Observation' }, { label: 'Action', wide: true },
  ];
  return (
    <table aria-label={sheet.name} className="w-full border-collapse text-left text-sm narrow:min-w-xl">
      <thead className="sticky top-0 bg-strip">
        <tr>{headings.map(({ label, wide }) => (
          <th key={label} scope="col" className={cn('border-b border-line-strong px-3 py-2 text-ui font-medium text-text-secondary',
            wide && 'hidden narrow:table-cell')}>{label}</th>
        ))}</tr>
      </thead>
      <tbody className="divide-y">
        {sheet.rows.map((row) => (
          <tr key={row.row} aria-current={row.row === citedId ? 'true' : undefined} className="align-top aria-[current=true]:bg-accent">
            <th scope="row" className="t px-3 py-2 text-ui text-text-secondary">{row.row}</th>
            <td className="t px-3 py-2 text-ui">{row.time}</td>
            <td className="hidden px-3 py-2 narrow:table-cell">{row.cell}</td>
            <td className="hidden px-3 py-2 narrow:table-cell">{row.status}</td>
            <td className="px-3 py-2 wrap-anywhere narrow:min-w-52">
              {(row.cell || row.status) && <p className="mb-1 flex flex-wrap gap-x-2 text-ui text-text-secondary narrow:hidden">
                {row.cell && <span>{row.cell}</span>}
                {row.status && <span>{row.status}</span>}
              </p>}
              {row.text}
              {row.action && <p className="mt-1 text-text-secondary narrow:hidden">{row.action}</p>}
            </td>
            <td className="hidden min-w-36 px-3 py-2 wrap-anywhere narrow:table-cell">{row.action}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SourceEntries({ entries, citedId }: { entries: SourceDocument['entries']; citedId?: number | string }) {
  return (
    <ol className="divide-y border-y">
      {entries.map((entry) => {
        const cited = citedId === entry.id;
        return (
          <li key={entry.id} aria-current={cited ? 'true' : undefined}
            className={cn('grid gap-1 py-3', cited && 'bg-accent px-3')}>
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-ui text-text-secondary">
              <time className="t">{entry.at}</time>
              {entry.by && <p className="wrap-anywhere">{entry.by}</p>}
              {cited && <span className="text-foreground">Cited entry</span>}
            </div>
            {entry.to && <p className="text-ui wrap-anywhere text-text-secondary">To {entry.to}</p>}
            <p className="text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap">{entry.text}</p>
          </li>
        );
      })}
    </ol>
  );
}
