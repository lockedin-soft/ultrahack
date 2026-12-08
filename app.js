import {project} from './replay.js';

const $ = id => document.getElementById(id);
const text = (tag, content, className) => {
  const node = document.createElement(tag);
  node.textContent = content;
  if (className) node.className = className;
  return node;
};
const labels = {unknown: 'Unknown', out_of_service: 'Out of service', back_in_service: 'Back in service', back_in_service_pending_regional_confirmation: 'Back in service · regional confirmation pending'};
const clock = value => value.slice(11, 16);
function refs(ids) {
  const row = text('span', 'Sources: ', 'score');
  for (const id of ids) {
    const link = text('a', `${id} `);
    link.href = `#source-${id}`;
    row.append(link);
  }
  return row;
}

try {
  const response = await fetch('./data/synthetic-incident.json');
  if (!response.ok) throw new Error(`Dataset request failed (${response.status})`);
  const scenario = await response.json();
  const times = [...new Set([...scenario.events.map(e => e.received_at), '2026-12-09T14:21:00+01:00'])].sort();
  for (const at of times) {
    const option = text('option', clock(at));
    option.value = at;
    $('time').append(option);
  }
  let selectedDraft = null;
  const longitudes = scenario.assets.map(a => a.position.lon);
  const latitudes = scenario.assets.map(a => a.position.lat);
  const minLon = Math.min(...longitudes), maxLon = Math.max(...longitudes);
  const minLat = Math.min(...latitudes), maxLat = Math.max(...latitudes);
  function render() {
    const state = project(scenario, $('time').value);
    const index = times.indexOf(state.at);
    $('previous').disabled = index === 0;
    $('next').disabled = index === times.length - 1;
    const active = state.findings.filter(f => !['historical_stale_report', 'pending_confirmation'].includes(f.kind));
    const stale = new Set(state.findings.filter(f => f.kind === 'potentially_stale_team').map(f => f.stale_team));
    for (const f of active.filter(f => f.kind === 'active_conflict')) stale.add(f.owner_team);
    $('metrics').replaceChildren();
    for (const [value, label] of [[state.visible.length, 'sources received'], [state.assets.length, 'unique map pins'], [active.length, 'active findings'], [stale.size, 'potentially stale teams']]) {
      const metric = text('div', '', 'metric');
      metric.append(text('strong', value), text('span', label));
      $('metrics').append(metric);
    }
    $('map').replaceChildren(text('span', 'NORTH REACH', 'region north'), text('span', 'SOUTH VALE', 'region south'));
    $('assets').replaceChildren();
    for (const [i, asset] of state.assets.entries()) {
      const pin = text('button', '', `pin ${asset.display}`);
      pin.dataset.asset = asset.id;
      pin.dataset.status = asset.display;
      pin.setAttribute('aria-label', `${asset.name}: ${labels[asset.display]}`);
      pin.style.left = `${20 + 60 * (asset.position.lon - minLon) / (maxLon - minLon)}%`;
      pin.style.top = `${22 + 52 * (maxLat - asset.position.lat) / (maxLat - minLat)}%`;
      pin.append(text('span', '', 'pin-dot'));
      const label = text('span', asset.name.replace(' (fictional)', ''), 'map-label');
      label.style.top = i === 1 ? '-36px' : '20px';
      if (i === 2) label.style.left = '-100px';
      label.append(text('small', asset.pending ? 'Restoration unconfirmed' : labels[asset.display]));
      pin.append(label);
      pin.addEventListener('click', () => $(`asset-${asset.id}`).scrollIntoView({behavior: 'smooth', block: 'center'}));
      $('map').append(pin);
      const card = text('article', '', 'asset');
      card.id = `asset-${asset.id}`;
      const status = text('p', labels[asset.display], asset.pending ? 'pending' : asset.display === 'out_of_service' ? 'outage' : 'status');
      card.append(text('h3', asset.name), status, text('p', `Last regionally confirmed: ${labels[asset.confirmed]}. Coherence ${asset.coherence.toFixed(1)} / 1 (illustrative).`, 'score'));
      if (asset.reported?.status === 'restoration_possible') card.append(text('p', 'Unconfirmed field report: restoration possible; confirmed outage retained.', 'pending'));
      if (asset.pending) card.append(text('p', `Confirm with ${asset.resolver.display_name} · ${asset.resolver.role}`, 'score'));
      if (asset.source_ids.length) card.append(refs(asset.source_ids));
      $('assets').append(card);
    }
    $('finding-count').textContent = `${active.length} active / ${state.findings.filter(f => f.kind === 'historical_stale_report').length} historical`;
    $('findings').replaceChildren();
    for (const finding of state.findings) {
      const card = text('article', '', `finding ${finding.kind === 'historical_stale_report' ? 'history' : ''}`);
      card.dataset.kind = finding.kind;
      card.append(text('strong', finding.kind.replaceAll('_', ' ')), text('p', finding.text), refs(finding.source_ids));
      $('findings').append(card);
    }
    if (!state.findings.length) $('findings').append(text('p', 'No active contradiction or stale receipt at this replay time.', 'quiet'));
    $('draft-list').replaceChildren();
    for (const draft of state.drafts) {
      const button = text('button', `Review draft → ${draft.recipient}`, 'draft-button');
      button.dataset.draft = draft.id;
      button.addEventListener('click', () => {selectedDraft = draft.id; showDraft(state);});
      $('draft-list').append(button);
    }
    function showDraft(snapshot) {
      const draft = snapshot.drafts.find(d => d.id === selectedDraft);
      $('draft-preview').replaceChildren();
      if (!draft) {
        $('draft-preview').append(text('p', snapshot.drafts.length ? 'Select a draft to review. Nothing is sent.' : 'No draft is needed yet. Nothing is sent.'));
        return;
      }
      $('draft-preview').append(text('strong', 'AWAITING HUMAN REVIEW · NOT SENT'), text('p', draft.text), refs(draft.source_ids), text('p', 'No approval or sending integration. Timeline advancement never sends messages.', 'muted'));
    }
    showDraft(state);
    $('followups').replaceChildren();
    for (const followup of state.followups) {
      const item = text('p', `Follow-up due: ${followup.contact.display_name} to call ${followup.client.name}. No call completion recorded. `, 'followup');
      item.append(refs([followup.source_id]));
      $('followups').append(item);
    }
    $('source-count').textContent = `${state.visible.length} visible · event time ≠ receipt time`;
    $('sources').replaceChildren();
    for (const event of [...state.visible].reverse()) {
      const card = text('article', '', 'source');
      card.id = `source-${event.id}`;
      card.append(text('h3', `${event.id} · ${event.sender_role}`), text('p', `Event ${clock(event.event_time)} · Received ${clock(event.received_at)} · ${event.sender_team} · ${event.channel} · ${event.language}`, 'meta'), text('p', event.text));
      $('sources').append(card);
    }
  }
  $('time').addEventListener('change', () => {selectedDraft = null; render();});
  function step(delta) {
    selectedDraft = null;
    $('time').selectedIndex += delta;
    render();
  }
  $('previous').addEventListener('click', () => step(-1));
  $('next').addEventListener('click', () => step(1));
  render();
} catch (error) {
  $('metrics').replaceChildren(text('p', `Unable to load the replay: ${error.message}. Serve this directory with npm start; do not open index.html as a file.`, 'finding'));
}
