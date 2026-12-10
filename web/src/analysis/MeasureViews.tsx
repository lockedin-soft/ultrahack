import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { reportTime } from '@/map/winter-storm-facts';
import type { AnalysisRow } from './analysis-api';
import { ReferenceButton, type OpenReference } from './References';

const number = new Intl.NumberFormat('en-GB', { maximumSignificantDigits: 17 });
const singularUnits: Record<string, string> = { facts: 'fact', customers: 'customer' };

export function displayValue(row: AnalysisRow) {
  const { value, unit, approximate } = row;
  if (value === undefined || value === null) return 'Unavailable';
  const formatted = typeof value === 'number' ? number.format(value) : String(value).replaceAll('_', ' ');
  const displayUnit = value === 1 && unit ? singularUnits[unit] ?? unit : unit;
  return [`${approximate ? '≈ ' : ''}${formatted}`, displayUnit].filter(Boolean).join(' ');
}

function rowContext(row: AnalysisRow) {
  return [row.detail, row.scope, row.as_of && `As of ${reportTime(row.as_of)}`].filter(Boolean).join(' · ');
}

export function MetricCards({ rows, onReference }: { rows: AnalysisRow[]; onReference: OpenReference }) {
  return (
    <ul className="grid gap-2 narrow:grid-cols-2 full:grid-cols-3">
      {rows.map((row) => (
        <li key={row.id}>
          <Card size="sm" variant="strip" className="h-full">
            <CardContent>
              <dl className="grid gap-1">
                <dt className="flex flex-wrap items-baseline justify-between gap-1 text-ui text-text-secondary">
                  <span className="break-words">{row.label}</span>
                  <ReferenceButton id={row.id} onReference={onReference} />
                </dt>
                <dd className="break-words font-heading text-xl font-semibold tabular-nums">{displayValue(row)}</dd>
                <dd className="text-xs text-muted-foreground">{rowContext(row)}</dd>
              </dl>
            </CardContent>
          </Card>
        </li>
      ))}
    </ul>
  );
}

export function BarChart({ rows, title, onReference }: { rows: AnalysisRow[]; title: string; onReference: OpenReference }) {
  const values = rows.flatMap((row) => typeof row.value === 'number' ? [row.value] : []);
  const magnitude = Math.max(1, ...values.map(Math.abs));
  const min = Math.min(0, ...values.map((value) => value / magnitude));
  const max = Math.max(0, ...values.map((value) => value / magnitude));
  const span = max - min || 1;
  const position = (scaled: number) => `${100 * (scaled - min) / span}%`;
  const zero = position(0);
  return (
    <ul className="grid gap-4" aria-label={title}>
      {rows.map((row) => {
        const scaled = typeof row.value === 'number' ? row.value / magnitude : 0;
        const width = `${100 * Math.abs(scaled) / span}%`;
        return (
          <li key={row.id} className="grid gap-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="break-words text-ui">{row.label}</span>
              <span className="inline-flex items-baseline gap-2 text-ui font-medium tabular-nums">
                {displayValue(row)} <ReferenceButton id={row.id} onReference={onReference} />
              </span>
            </div>
            <div aria-hidden="true" className="relative h-2 rounded-sm bg-background">
              <span className="absolute inset-y-0 rounded-sm bg-primary" style={{ insetInlineStart: position(Math.min(0, scaled)), width }} />
              {min < 0 && max > 0 && <span className="absolute inset-y-0 border-l border-ring" style={{ insetInlineStart: zero }} />}
            </div>
            <p className="text-xs text-muted-foreground">{rowContext(row)}</p>
          </li>
        );
      })}
    </ul>
  );
}

export function ReplayComparison({ rows, title, onReference }: { rows: AnalysisRow[]; title: string; onReference: OpenReference }) {
  const times = [...new Set(rows.flatMap(({ as_of }) => as_of ? [as_of] : []))].sort();
  const facts = new Map<string, Map<string, AnalysisRow>>();
  for (const row of rows) {
    if (!row.fact_key || !row.as_of) continue;
    const records = facts.get(row.fact_key) ?? new Map();
    records.set(row.as_of, row);
    facts.set(row.fact_key, records);
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full table-fixed border-y text-left text-ui" aria-label={title}>
        <thead className="border-b text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="py-2 pr-2 font-medium">Fact</th>
            {times.map((time) => <th scope="col" key={time} className="py-2 pr-2 font-medium"><time dateTime={time}>{reportTime(time)}</time></th>)}
          </tr>
        </thead>
        <tbody className="divide-y">
          {[...facts].map(([key, records]) => {
            const first = records.values().next().value;
            return (
              <tr key={key} className="align-top">
                <th scope="row" className="break-words py-2 pr-2 font-medium">
                  {first?.label}
                  <span className="block text-xs font-normal text-muted-foreground">
                    {[first?.property?.replaceAll('_', ' '), first?.scope].filter(Boolean).join(' · ')}
                  </span>
                </th>
                {times.map((time) => {
                  const row = records.get(time);
                  return (
                    <td key={time} className="break-words py-2 pr-2 tabular-nums">
                      {row ? (
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                          <span>{displayValue(row)}</span>
                          <ReferenceButton id={row.id} onReference={onReference} />
                        </div>
                      ) : <span className="text-muted-foreground">Unavailable</span>}
                      {row?.conflicts?.some(({ resolved }) => !resolved) && (
                        <div><Badge variant="outline" className="text-iq-conflict">Disputed</Badge></div>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
