import { cn } from '@/lib/utils';
import { LOCATION_STATUS } from './crisis-statuses';
import { StatusLabel } from './StatusLabel';
import type { LocationStatus, ReportedLocation, StatusDef } from './types';

export type LocationTableProps = {
  locations: ReportedLocation[];
  /** How each status shows. Default LOCATION_STATUS. */
  statuses?: Record<LocationStatus, StatusDef>;
  /** Column headings. */
  columns?: { location: string; status: string; at: string };
  /** Shown when no location is reported. */
  emptyText?: string;
  className?: string;
};

const COLUMNS = { location: 'Location', status: 'Reported status', at: 'At' };

/** Reported locations, one row each: the schematic number when drawn, the name, the status and when it was reported. */
export function LocationTable({ locations, statuses = LOCATION_STATUS, columns = COLUMNS, emptyText = 'No location reported.', className }: LocationTableProps) {
  if (!locations.length) return <p className="py-2 text-sm text-text-tertiary wall:text-title">{emptyText}</p>;
  return (
    <table className={cn('w-full table-fixed border-collapse text-left text-sm wall:text-title', className)}>
      <colgroup>
        <col className="w-[--spacing(7)] wall:w-[--spacing(9)]" />
        <col />
        <col className="w-[40%] narrow:w-[42%]" />
        <col className="w-[--spacing(12)] narrow:w-[--spacing(14)] wall:w-[--spacing(18)]" />
      </colgroup>
      <thead className="bg-muted text-2xs tracking-wide text-text-tertiary uppercase wall:text-lg">
        <tr>
          <th scope="col" colSpan={2} className="py-1.5 pl-3 font-normal wall:py-2">{columns.location}</th>
          <th scope="col" className="py-1.5 font-normal">{columns.status}</th>
          <th scope="col" className="py-1.5 pr-3 text-right font-normal">{columns.at}</th>
        </tr>
      </thead>
      <tbody>
        {locations.map((location) => {
          const status = statuses[location.status];
          return (
            <tr key={location.id} className="border-b bg-muted/40">
              <td className={cn('t py-2 pl-3 text-xs wall:py-2.5 font-normal wall:text-lg', status.tone)}>
                {location.marker !== undefined && <><span className="sr-only">Marker </span>{location.marker}</>}
              </td>
              <th scope="row" className="py-2 pr-3 font-normal wall:truncate">{location.name}</th>
              <td className="py-2 pr-2"><StatusLabel status={status} className="flex" /></td>
              <td className="py-2 pr-3 text-right"><time className="t font-normal text-text-secondary">{location.at}</time></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
