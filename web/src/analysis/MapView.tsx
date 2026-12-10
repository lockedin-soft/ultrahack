import { useMemo, useState } from 'react';
import { IncidentMap } from '@/incident/IncidentMap';
import { incidentMapData } from '@/incident/incident-map';
import type { GridData } from '@/map/grid-adapter';
import { gridSubjects, reportedAssets } from '@/map/reported-assets';
import type { AnalysisRow } from './analysis-api';

declare const __BELGIUM_MAP_DATA__: GridData;
const grid = __BELGIUM_MAP_DATA__;
const subjects = gridSubjects(grid);

export function MapView({ rows, title }: { rows: AnalysisRow[]; title: string }) {
  const [selected, setSelected] = useState<string>();
  const data = useMemo(() => {
    const ids = new Set(rows.flatMap((row) => (row.asset_ids ?? []).flatMap((asset) => {
      const match = subjects.get(asset);
      return match ? [match.id] : [];
    })));
    const facts = rows.flatMap((row) => row.asset_ids?.length === 1 && row.property && row.claim_id &&
      row.at && row.value !== undefined && row.current !== false && !row.retracted_at ? [{
        subject_id: row.asset_ids[0], property: row.property, value: row.value, observed_at: row.at,
        claim_id: row.claim_id, fact_key: row.id,
      }] : []);
    const disputed = new Set(rows.filter((row) => row.conflicts?.some(({ resolved }) => !resolved))
      .flatMap((row) => (row.asset_ids ?? []).map((asset) => subjects.get(asset)?.id)));
    const map = incidentMapData(grid, reportedAssets(facts, subjects), ids);
    return {
      ...map,
      lines: map.lines.map((line) => disputed.has(line.id) ? { ...line, disputed: 'Sources disagree' } : line),
    };
  }, [rows]);
  return (
    <div className="flex aspect-video min-h-56 flex-col overflow-hidden rounded-md border">
      <IncidentMap data={data} label={title} selected={selected} onSelect={setSelected} />
    </div>
  );
}
