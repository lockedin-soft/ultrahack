import type { ClockTime } from './types';

export type CrisisRoomTopBarProps = {
  /** Product and screen, for example ["Axiom", "Crisis room"]. */
  breadcrumb: string[];
  /** Shown in the middle when the data is not real. */
  dataNotice?: string;
  reportAt: ClockTime;
  now: ClockTime;
  timeZone: string;
};

/** The wall's top line: where you are, whether the data is real, the latest report and the clock. */
export function CrisisRoomTopBar({ breadcrumb, dataNotice, reportAt, now, timeZone }: CrisisRoomTopBarProps) {
  return (
    <header className="flex flex-wrap items-baseline gap-x-10 gap-y-1 border-b py-4 wall:py-5">
      <nav aria-label="Breadcrumb">
        <ol className="flex items-baseline gap-2 text-lg font-medium tracking-wide uppercase wall:text-title">
          {breadcrumb.map((part, index) => (
            <li key={part} className="flex items-baseline gap-2">
              {index > 0 && <span aria-hidden="true" className="text-muted-foreground">/</span>}
              <span aria-current={index === breadcrumb.length - 1 ? 'page' : undefined}>{part}</span>
            </li>
          ))}
        </ol>
      </nav>
      {dataNotice && <p className="narrow:ml-auto text-ui tracking-wide text-text-tertiary uppercase wall:text-lg">{dataNotice}</p>}
      <p className="narrow:ml-auto text-sm text-text-tertiary wall:text-xl">
        Latest operational report <time className="t font-normal">{reportAt}</time>
      </p>
      <p className="text-xl font-medium wall:text-display">
        <time className="t font-medium">{now}</time> {timeZone}
      </p>
    </header>
  );
}
