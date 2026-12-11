export type BriefHeadlineProps = {
  headline: string;
  summary: string;
  /** id of the headline, for aria-labelledby. */
  id?: string;
};

/** The one-sentence situation and the line that qualifies it. The headline is the screen's h1. */
export function BriefHeadline({ headline, summary, id }: BriefHeadlineProps) {
  return (
    <div className="grid gap-1">
      <h1 id={id} className="text-display font-medium tracking-tight text-balance wall:text-counter">{headline}</h1>
      <p className="text-md text-text-secondary wall:text-display">{summary}</p>
    </div>
  );
}
