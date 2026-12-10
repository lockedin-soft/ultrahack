import json
from datetime import UTC, datetime
from decimal import Decimal
from hashlib import sha256
from shutil import copyfile
import subprocess
import sys

from backend.app import import_model
from backend.app.import_tool import FULL_MODEL, PROVIDER, TOOL
from backend.import_dataset import CorpusManifest, parse_dataset_source
from test_conversational_import import DATA, S1, S3, _query, _run, _submit_source_records, dataset


def test_original_s3_forecast_and_status_controls(client, tmp_path, monkeypatch):
    monkeypatch.setenv('ULTRAHACK_IMPORT_TOKEN', 'qa-import')
    def no_provider_network(*args, **kwargs):
        raise AssertionError('provider access is forbidden in this test')

    monkeypatch.setattr(import_model, '_request', no_provider_network)
    root = DATA.parents[1]
    subprocess.run([sys.executable, '-m', 'backend.grid_dataset'], cwd=root, check=True, capture_output=True)
    labels = json.loads((root / 'tests' / 'reviewed-extraction-cases.json').read_text(encoding='utf-8'))
    cases = [c for c in labels['cases'] if c['id'] in {'S3-01', 'S3-02'}]
    relative, = {e['path'] for case in cases for e in case['evidence']}
    source = DATA / relative
    destination = tmp_path / 'case-corpus' / relative
    destination.parent.mkdir(parents=True)
    copyfile(source, destination)
    raw = source.read_bytes()
    digest = sha256(raw).hexdigest()
    manifest = CorpusManifest('a' * 40, 'b' * 40, {relative: digest})
    raw_records = {r.locator: r for r in parse_dataset_source(DATA, source, 'teams', raw)}
    line_ids = {}
    for case in cases:
        for evidence in case['evidence']:
            record = raw_records[evidence['locator']]
            line_ids[record.locator], = [i for i, line in enumerate(record.body.split('\n'), 1)
                                         if evidence['span'] in line]
            assert digest == evidence['artifact_sha256']
    expected = {p['locator']: p for case in cases for p in case['expected_proposals']}

    class DeterministicSourceModel(import_model.OpenRouter):
        def estimate(self, messages, *, tool=None):
            assert tool['function']['name'] == TOOL
            return Decimal(0)

        def complete(self, messages, *, tool=None):
            current = json.loads(messages[1]['content'])['current']
            locator = current['locator']
            if locator not in expected:
                return '{"candidates":[]}', Decimal(0)
            authored = expected[locator]
            item = tool['function']['parameters']['properties']['candidates']['items']
            form, = [v for v in item['anyOf'] if authored['kind'] in v['properties']['kind']['enum']]
            candidate = dict.fromkeys(form['required'])
            candidate.update(kind=authored['kind'], modality=authored['modality'], name=authored['name'],
                             line=line_ids[locator], value=authored['value'])
            if authored['kind'] == 'property':
                candidate['subject'] = 'Zwijndrecht-Kanaal'
            candidates = [candidate]
            if locator == '/messages/13':
                candidates = [{**candidate, 'qualifier': '~'}, candidate]
            if locator == '/messages/20':
                candidates.append({**candidate, 'subject': '150.89'})
            return json.dumps({'candidates': candidates}, ensure_ascii=False), Decimal(0)

    result = _run(client, DeterministicSourceModel('offline-fixture', FULL_MODEL, PROVIDER, 4096, forced_tool=True),
                  tmp_path / 'case-corpus', (S3,), manifest=manifest)
    rows = _query('''SELECT r.locator, c.rejection, c.interpretation, c.claim_id
                     FROM import_candidates c JOIN import_extractions e ON e.id=c.extraction_id
                     JOIN import_records r ON e.record_id=r.id ORDER BY r.locator, c.ordinal''')
    got = [(r['locator'], r['rejection'], bool(r['claim_id']),
            None if r['interpretation'] is None else {key: r['interpretation'].get(key) for key in
            ('modality', 'value', 'qualifier', 'origin', 'time_basis', 'projection_reason', 'resolved_subject_id')})
           for r in rows]
    assert result['status'] == 'complete', result['error']
    assert [(r['locator'], bool(r['claim_id'])) for r in rows] == [(l, l == '/messages/11') for l in
        ('/messages/11', '/messages/13', '/messages/13', '/messages/20', '/messages/20', '/messages/3', '/messages/7')], got
    assert all(r['rejection'] is None for r in rows), got
    station_repost, circuit_repost = [r['interpretation'] for r in rows if r['locator'] == '/messages/20']
    assert station_repost['origin']['reason'] == circuit_repost['origin']['reason'] == 'unresolved_relay'
    assert circuit_repost['resolved_subject_id'] == 'circuit:188-190-3'
    assert 'projection_reason' not in circuit_repost, got  # The explicit circuit state passed enum grounding.
    assert all(r['interpretation']['projection_reason'] == 'approximate_numeric_value'
               for r in rows if r['locator'] == '/messages/13')
    for case in cases:
        for check in case['fact_checks']:
            fetched = client.get(f"/api/facts/{check['fact_key']}", params={
                'scenario_id': S3, 'projection_id': result['projection_id'], 'valid_at': check['valid_at'],
                'known_at': datetime.now(UTC).isoformat(),
            }).raise_for_status().json()
            assert (fetched['fact'] or {}).get('value') == check['expected_value']
            if check['expected_citation_locator']:
                evidence, = fetched['evidence']
                assert evidence['provenance']['citation']['locator'] == check['expected_citation_locator']


def test_approximate_reading_cannot_project_by_cropping_qualifier(client, dataset):
    bodies = ['220.142 interrupted load ~45 MW.', '220.142 interrupted load 45 MW.']
    records = [{'locator': f'/messages/{index}', 'conversation': 'Operations', 'body': body,
                'source_time': f'2027-01-19T13:0{index}:00Z', 'source_time_text': None, 'metadata': {}}
               for index, body in enumerate(bodies)]
    candidate = {'kind': 'property', 'subject': '220.142', 'name': 'interrupted_load_mw',
                 'modality': 'observed', 'value': 45}
    # Put the antecedent in a separate prior record so the quoted value can start after “~”.
    anchor = {**records[0], 'locator': '/messages/anchor', 'body': '220.142',
              'source_time': '2027-01-19T12:59:00Z'}
    _, ids, submit = _submit_source_records(client, 'meter-with-context.json', S1, [anchor, *records])
    approximate, = submit(1, [{**candidate, 'evidence': '45 MW.',
                             'context': [{'record_id': ids[0], 'quote': '220.142'}]}])
    exact, = submit(2, [{**candidate, 'evidence': bodies[1]}])
    assert approximate['rejection'] is None and not approximate['claim_id']
    assert approximate['interpretation']['projection_reason'] == 'approximate_numeric_value'
    assert exact['rejection'] is None and exact['claim_id']
