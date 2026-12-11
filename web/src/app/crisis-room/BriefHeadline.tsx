export type BriefHeadlineProps = {
  /** A short label above the headline, for example "Coordinator brief". */
  eyebrow: string;
  headline: string;
  summary: string;
  /** id of the headline, for aria-labelledby. */
  id?: string;
};

/** The one-sentence situation and the line that qualifies it. The headline is the screen's h1. */
export function BriefHeadline({ eyebrow, headline, summary, id }: BriefHeadlineProps) {
  return (
    <div className="grid gap-1">
      <p className="text-ui tracking-wide text-text-tertiary uppercase full:text-xl">{eyebrow}</p>
      <h1 id={id} className="text-display font-medium tracking-tight text-balance full:text-counter">{headline}</h1>
      <p className="text-md text-text-secondary full:text-display">{summary}</p>
    </div>
  );
}
