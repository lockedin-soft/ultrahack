"""Turn the SYN-2027-S1 winter storm scenario into a typed module for the web app.

Run from the repository root:
    python3 scripts/build_winter_storm_sources.py
It reads data/1_dataset_for_teams/SYN-2027-S1_Winter_storm_icing/ and writes
web/src/app/winter-storm/sources.generated.json: logging tabs, the ACTIES list, every dated message
(Teams, WhatsApp, calls, e-mails, briefing transcripts, notes, social media, press), the press releases
(published and draft) and the roster.
Texts stay in their original language. Needs openpyxl.
"""
import csv, email, glob, json, os, re, zipfile
from email import policy
import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'data/1_dataset_for_teams/SYN-2027-S1_Winter_storm_icing')
OUT = os.path.join(ROOT, 'web/src/app/winter-storm/sources.generated.json')


def hhmm(value):
    m = re.match(r'^(\d{1,2})[hu:](\d{2})', str(value or '').strip())
    return f'{int(m.group(1)):02d}:{m.group(2)}' if m else None


def clean(text):
    return ' '.join(str(text).split())


def lang(text):
    t = f' {text.lower()} '
    nl = sum(w in t for w in (' de ', ' het ', ' een ', ' niet ', ' nog ', ' klanten', ' wij ', ' geen ', ' voor ', ' van ', ' brandweer', ' lijn '))
    fr = sum(w in t for w in (' le ', ' la ', ' les ', ' des ', ' pas ', ' est ', ' sur ', ' une ', ' pour ', ' avec ', ' clients', ' déclench'))
    en = sum(w in t for w in (' the ', ' is ', ' and ', ' not ', ' we ', ' to ', ' for ', ' of ', ' line ', ' back '))
    return max((('en', en), ('nl', nl), ('fr', fr)), key=lambda p: p[1])[0]


tabs, acties, messages = {}, [], []
wb = openpyxl.load_workbook(os.path.join(SRC, 'logging/Crisis_Logging_SYN-2027-S1.xlsx'))
for name in wb.sheetnames:
    ws = wb[name]
    rows = list(ws.iter_rows(values_only=True))
    if name == 'ACTIES':
        for r in rows[1:]:
            if r[1]:
                acties.append({'time': hhmm(r[0]), 'text': clean(r[1]), 'status': clean(r[2] or ''), 'who': r[3]})
        continue
    if name in ('Guideline', 'Feedback', 'overview'):
        continue
    hidden = {i for i, d in ws.row_dimensions.items() if d.hidden}
    colour = ws.sheet_properties.tabColor.rgb if ws.sheet_properties.tabColor else None
    items, last = [], None
    for i, r in enumerate(rows[1:], start=2):
        if not any(r):
            continue
        time = hhmm(r[0]) or last
        last = time
        items.append({'time': time, 'cell': r[1], 'status': r[2], 'text': clean(r[3] or ''), 'action': clean(r[4]) if r[4] else None,
                      'hidden': i in hidden, 'row': i})
    tabs[name] = {'colour': colour, 'rows': items}


def add(time, kind, channel, sender, text, file, to=None, role=None):
    text = clean(text)
    message = {'time': time, 'kind': kind, 'channel': channel, 'sender': sender, 'text': text, 'lang': lang(text), 'file': file}
    if to:
        message['to'] = to  # who received it, with their role or organisation
    if role:
        message['role'] = role  # the sender's role and organisation
    messages.append(message)


for f in sorted(glob.glob(f'{SRC}/teams/*.json')):
    for m in json.load(open(f))['messages']:
        add(m['createdDateTime'][11:16], 'chat', 'Teams · ' + os.path.basename(f)[:-5].replace('_', ' '),
            m['from']['user']['displayName'], m['body']['content'], 'teams/' + os.path.basename(f))
for f in sorted(glob.glob(f'{SRC}/whatsapp/*.txt')):
    group = os.path.basename(f)[len('WhatsApp Chat - '):-4]
    for line in open(f):
        m = re.match(r'^\d\d/\d\d/\d{4}, (\d\d:\d\d) - ([^:]+): (.*)$', line.strip())
        if m and m.group(1) != '00:00':
            add(m.group(1), 'chat', 'WhatsApp · ' + group, m.group(2), m.group(3), 'whatsapp/' + os.path.basename(f))
for f in sorted(glob.glob(f'{SRC}/calls/*.txt')):
    s = open(f).read()
    who = lambda key: re.sub(r' \(.*', '', re.search(key + r':\s*(.+)', s).group(1))
    body = s.split('-' * 20)[-1].strip().lstrip('-').strip()
    name = os.path.basename(f)
    add(f'{name[:2]}:{name[2:4]}', 'call', f'Call to {who("To")}', who('From'), body, 'calls/' + name,
        to=re.search(r'To:\s*(.+)', s).group(1).strip(), role=re.search(r'From:\s*.+?\((.+)\)', s).group(1))
for f in sorted(glob.glob(f'{SRC}/email/*.eml')):
    msg = email.message_from_file(open(f), policy=policy.default)
    body = msg.get_body(preferencelist=('plain',)).get_content().split('--\n')[0]
    name = os.path.basename(f)
    add(f'{name[:2]}:{name[2:4]}', 'email', 'E-mail · ' + clean(str(msg['Subject']).replace('[EXERCISE]', '')),
        re.sub(r'"| <.*', '', str(msg['From'])), body, 'email/' + name,
        to=', '.join(re.sub(r'"| <.*', '', a).strip() + (' (' + a.split('@')[1].split('.')[0].replace('_', ' ') + ')' if '@' in a else '')
                     for a in str(msg['To'] or '').split(',') if a.strip()))
for f in sorted(glob.glob(f'{SRC}/transcripts/*.txt')):
    for line in open(f):
        m = re.match(r'^\[(\d\d:\d\d):\d\d\] ([^:]+): (.*)$', line.strip())
        if m:
            add(m.group(1), 'transcript', 'Crisis room briefing', m.group(2), m.group(3), 'transcripts/' + os.path.basename(f))
for f in sorted(glob.glob(f'{SRC}/notes/*.txt')):
    lines = [l.strip() for l in open(f) if l.strip() and not l.startswith('[SYNTHETIC')]
    name = os.path.basename(f)
    add(f'{name[:2]}:{name[2:4]}', 'note', lines[0].split(' — ')[0], lines[0].split(' — ')[-1],
        ' · '.join(l.replace('[post-it] ', '') for l in lines[1:]), 'notes/' + name)
with open(f'{SRC}/social/social_media_export.csv') as fh:
    for r in csv.DictReader(fh):
        add(r['timestamp'][11:16], 'social', f"{r['platform']} · {r['account']}", r['account'], r['text'], 'social/social_media_export.csv')
for f in sorted(glob.glob(f'{SRC}/press/*.html')):
    s = clean(re.sub(r'<[^>]+>', ' ', open(f).read())).replace('[SYNTHETIC – EXERCISE // OEFENING // EXERCICE]', '').replace('&#x27;', '’')
    name = os.path.basename(f)
    outlet = re.search(r'fictional news outlet (.+?) ', s)
    add(f'{name[:2]}:{name[2:4]}', 'press', 'Press', name[10:-5].replace('_', ' '), s.split('fictional news outlet')[0].strip(' –'), 'press/' + name)

releases = []
for f in sorted(glob.glob(f'{SRC}/press/*.docx')):
    xml = zipfile.ZipFile(f).read('word/document.xml').decode()
    paras = [clean(re.sub(r'<[^>]+>', '', p)) for p in xml.split('</w:p>')]
    paras = [p for p in paras if p and not p.startswith('[SYNTHETIC')]
    name = os.path.basename(f)
    meta = next(p for p in paras if p.startswith('Elia'))
    body = paras[paras.index(meta) + 1:]
    releases.append({'time': meta.split()[-1], 'status': 'draft' if name[5:].startswith('draft') else 'published',
                     'lang': re.search(r'Language: (\w+)', ' '.join(paras)).group(1).lower(),
                     'title': body[1], 'text': ' '.join(body[2:]), 'file': 'press/' + name})

messages.sort(key=lambda m: m['time'])
with open(f'{SRC}/roster_crisis_contacts.csv') as fh:
    roster = [{'name': r['name'], 'role': r['role'], 'team': r['crisis_cell'], 'organisation': r['organisation']} for r in csv.DictReader(fh)]

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, 'w') as out:
    json.dump({'note': 'GENERATED by scripts/build_winter_storm_sources.py from data/1_dataset_for_teams/SYN-2027-S1_Winter_storm_icing. Do not edit. Synthetic exercise data; texts in their original language.',
               'tabs': tabs, 'acties': acties, 'messages': messages, 'releases': releases, 'roster': roster}, out, ensure_ascii=False, indent=1)
print(f'{len(tabs)} tabs, {len(acties)} actions, {len(messages)} messages, {len(releases)} press releases, {len(roster)} people -> {os.path.relpath(OUT, ROOT)}')
