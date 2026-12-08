// Pure projection of received source events. No network, persistence or sending.
const time = value => Date.parse(value);
const latest = rows => rows.reduce((best, row) => !best || time(row.event_time) > time(best.event_time) ? row : best, null);

export function project(scenario, at) {
  const visible = scenario.events.filter(e => time(e.received_at) <= time(at));
  const byId = new Map(visible.map(e => [e.id, e]));
  const withdrawn = new Set(visible.flatMap(e => e.withdraws ?? []));
  const findings = [];
  const drafts = [];
  const addDraft = (id, recipient, sourceIds, text) => drafts.push({id, recipient, source_ids: sourceIds, text, review_status: 'awaiting_human_review', delivery: 'not_sent'});
  const assets = scenario.assets.map(asset => {
    const reports = visible.filter(e => e.asset_id === asset.id && e.kind === 'status');
    const confirmed = latest(reports.filter(e => e.confirmation === 'regional_confirmed'));
    const current = latest(reports);
    const pending = current && current !== confirmed && (!confirmed || time(current.event_time) > time(confirmed.event_time));
    const resolver = scenario.contacts.find(c => c.team === (confirmed?.sender_team ?? current?.sender_team));
    const status = pending && current.status === 'back_in_service' ? 'back_in_service_pending_regional_confirmation' : confirmed?.status ?? 'unknown';
    const sourceIds = new Set([confirmed?.id, pending ? current.id : null].filter(Boolean));
    const activeDrafts = visible.filter(e => e.kind === 'draft' && e.asset_id === asset.id && !withdrawn.has(e.id));
    for (const draft of activeDrafts) {
      if (!current || draft.claimed_status === current.status) continue;
      sourceIds.add(draft.id);
      findings.push({kind: 'active_conflict', asset_id: asset.id, owner_team: draft.sender_team, source_ids: [current.id, draft.id], text: `Hold ${draft.id}: its outage claim conflicts with the newer operational evidence. Later draft creation is not a new observation.`});
      addDraft(`hold:${draft.id}`, draft.sender_team, [current.id, draft.id], `Hold the unsent press draft ${draft.id}. ${asset.name}: ${pending ? 'restoration reported; regional confirmation is pending' : 'restoration confirmed by the regional centre'}. ${pending ? `Ask ${resolver?.display_name ?? 'the regional duty controller'} to confirm before approving an external line.` : 'Review and replace the old line before any external communication.'}`);
    }
    if (pending) {
      findings.push({kind: current.status === 'restoration_possible' ? 'unconfirmed_contradiction' : 'pending_confirmation', asset_id: asset.id, source_ids: [...sourceIds].filter(id => byId.get(id).kind === 'status'), text: `Regional confirmation required. Ask ${resolver?.display_name ?? 'the regional duty controller'}; a report is not a confirmed restoration.`});
      addDraft(`confirm:${asset.id}`, resolver?.team ?? 'regional-centre', [current.id], `Can you confirm ${asset.name}'s operational status, confirmation time and affected client supply? The latest report is unconfirmed.`);
    }
    const recipients = new Set(visible.filter(e => e.kind === 'team_receipt' && e.asset_id === asset.id).map(e => e.recipient_team));
    for (const recipient of recipients) {
      const receipt = latest(visible.filter(e => e.kind === 'team_receipt' && e.asset_id === asset.id && e.recipient_team === recipient));
      const receivedFact = latest(receipt.fact_source_ids.map(id => byId.get(id)));
      if (!current || time(receivedFact.event_time) >= time(current.event_time)) continue;
      findings.push({kind: 'potentially_stale_team', asset_id: asset.id, stale_team: recipient, source_ids: [receipt.id, current.id], text: `${recipient} last recorded receipt: ${receipt.event_time.slice(11,16)} (${receivedFact.status.replaceAll('_', ' ')}). No newer receipt is recorded; actual awareness is unknown.`});
      addDraft(`update:${asset.id}:${recipient}`, recipient, [receipt.id, current.id], `${asset.name}: ${pending ? 'restoration reported, pending regional confirmation' : status.replaceAll('_', ' ') + ', regionally confirmed'} at ${current.event_time.slice(11,16)}. Please acknowledge. Field work instructions remain a human decision.`);
    }
    for (const report of reports) {
      if (confirmed && time(report.event_time) < time(confirmed.event_time) && time(report.received_at) > time(confirmed.received_at)) {
        findings.push({kind: 'historical_stale_report', asset_id: asset.id, source_ids: [confirmed.id, report.id], text: `Delayed ${report.id} describes ${report.event_time.slice(11,16)}, received ${report.received_at.slice(11,16)}. Historical evidence; do not roll back the pin.`});
      }
    }
    const conflict = findings.some(f => f.asset_id === asset.id && f.kind === 'active_conflict');
    return {...asset, display: status, confirmed: confirmed?.status ?? 'unknown', source_ids: [...sourceIds], coherence: pending ? (conflict ? 0.3 : 0.5) : confirmed ? 0.9 : 0, pending, resolver, reported: pending ? current : null};
  });
  const followups = [];
  for (const client of scenario.clients) {
    const restoration = latest(visible.filter(e => e.kind === 'status' && e.confirmation === 'regional_confirmed' && e.client_supply_restored?.includes(client.id)));
    if (!restoration) continue;
    const contact = scenario.contacts.find(c => c.id === client.internal_contact);
    followups.push({client, contact, source_id: restoration.id});
    addDraft(`client:${client.id}`, contact.team, [restoration.id], `${contact.display_name}: supply to ${client.name} is confirmed restored at ${restoration.event_time.slice(11,16)}. Please review and arrange a client call. No call is recorded as completed.`);
  }
  return {at, visible, assets, findings, drafts, followups};
}
