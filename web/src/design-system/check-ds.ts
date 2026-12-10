/**
 * Design system audit. Fails when app code bypasses the DS foundations or components.
 * Run: npm run check:ds
 *
 * A line may opt out with a reason: put "ds-allow: <reason>" on that line or on the line above.
 * Every opt-out is listed in the report, so a reviewer can check each reason.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { __unstable__loadDesignSystem } from '@tailwindcss/node';

const root = join(import.meta.dirname, '..');
// index.css defines the tokens, so it is the only file where raw values may live.
// The DS docs in design-system/ are checked too. A token preview that must show a raw value opts out with ds-allow.
const exempt = ['index.css'];
// DS components may hold raw controls (they ARE the controls), but must still use tokens and the DS cn.
const dsComponents = 'components/ui/';
// App code that some checks read. A check skips a file or folder that does not exist.
const appDirs = ['app'].filter((d) => existsSync(join(root, d)));
const appCss = 'app/app.css';
const appLogo = 'app/icons.tsx';
const appMap = 'app/Map.tsx';

/** next: the line after this one, for rules that look at a value on the next line. */
type Rule = { id: string; test: (line: string, file: string, next: string) => boolean; hint: string };

const isTsx = (f: string) => f.endsWith('.tsx') || f.endsWith('.ts');
/** Quoted strings that hold classes: every string in a DS component (cva tables), else strings on a line that sets a class. */
const classStrings = (l: string, f: string) =>
  f.startsWith(dsComponents) || /className|\bcn\(|\bcva\(/.test(l) ? [...l.matchAll(/(["'`])((?:(?!\1).)*)\1/g)].map((m) => m[2]) : [];
/** Strings inside className="…" or className={…} on one line. A string after === or !== is a value to compare, not a class. */
function classNameStrings(l: string) {
  const out: string[] = [];
  for (const m of l.matchAll(/className=/g)) {
    let i = m.index + m[0].length;
    if (l[i] === '"' || l[i] === "'") { const end = l.indexOf(l[i], i + 1); if (end > i) out.push(l.slice(i + 1, end)); continue; }
    if (l[i] !== '{') continue;
    let depth = 0, j = i;
    for (; j < l.length; j++) {
      const ch = l[j];
      if (ch === '"' || ch === "'" || ch === '`') { const end = l.indexOf(ch, j + 1); if (end < 0) break; if (!/[!=]==?\s*$/.test(l.slice(i, j))) out.push(l.slice(j + 1, end)); j = end; continue; }
      if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) break;
    }
    i = j;
  }
  return out;
}
/** Words of a string that look like classes (no capitals or spaces inside a word, so "Replay time" is not a class list). */
const classWords = (str: string) => /[A-Z]/.test(str.replace(/\[[^\]]*\]|\$\{[^}]*\}/g, '')) ? [] : str.replace(/\$\{[^}]*\}/g, ' ').split(/\s+/).filter(Boolean);
/** Where inline <svg> may stay: DS components, the logo, the DS docs and the map, which draws its own shapes. */
/** True when one class word, after its variants (hover:, [&>svg]: …), ends or starts with the ! (important) modifier. */
const isImportant = (w: string) => /^(?:[^\s:]+:)*!-?[a-z[]/.test(w) || /[^!\s]!$/.test(w);
/** Tailwind's default breakpoints and px breakpoints. The console has its own: narrow, compact, mid, full, wide. */
const TW_BREAKPOINT = /(?<=^|[\s"'`{(:])(?:max-)?(?:sm|md|lg|xl|2xl):(?=[\w[!&*-])|(?<![\w-])(?:max|min)-\[\d+(?:\.\d+)?px\]:/;
const CSS_PX_MEDIA = /@media[^{]*\(\s*(?:(?:max|min)-width\s*:\s*\d+(?:\.\d+)?px|width\s*[<>]=?\s*\d+(?:\.\d+)?px)/;
/** Utility classes with a raw time or a Tailwind easing: duration-200, delay-100, ease-in-out, duration-[250ms]. */
const TW_MOTION = /(?<![\w-])(?:[^\s:"'`]+:)*(?:(?:duration|delay)-(?:\d|\[)|ease-(?:in|out|in-out|linear|\[)(?![\w-]))/;
/** A raw time in a transition or animation value, in CSS, in a style string or in an arbitrary [property:value] class. */
const RAW_TIME = /(?:transition|animation)[\w-]*\s*:[^;'"`}\]]*?(?<![\w.-])\d*\.?\d+m?s\b|\b(?:transition|animation)(?:Duration|Delay)?\s*:\s*['"`][^'"`]*?(?<![\w.-])\d*\.?\d+m?s\b/;
/** Raw z-index: z-10, -z-1, z-[60], zIndex: 5, z-index: 5. 0 and auto are fine. */
const RAW_Z = /(?<![\w-])-?z-(?:[1-9]\d*|\[-?\d+\])(?![\w-])|\bzIndex\s*:\s*['"`]?-?[1-9]|\bz-index\s*:\s*-?[1-9]/;
/** Motion in script: Web Animations API options with a number or an easing string, and constants of ms. */
const JS_MOTION = /\bduration\s*:\s*\d|\beasing\s*:\s*['"`]|\b(?![A-Z\d_]*(?:POLL|TIMEOUT|INTERVAL|TTL|DEBOUNCE|THROTTLE|RETRY))[A-Z][A-Z\d_]*_MS\s*=\s*\d|\bconst\s+D\s*=\s*\d{2,}/;
const svgAllowed = (f: string) => f.startsWith(dsComponents) || f === appLogo || f === appMap || f.startsWith('design-system/');
const rules: Rule[] = [
  { id: 'hex-colour', hint: 'use a colour token: var(--…) or a Tailwind colour utility',
    test: (l) => /#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?(?:[0-9a-fA-F]{2})?\b(?![\w-])/.test(l.replace(/&#\d+;|href="#[^"]*"|'#\/[^']*'|"#\/[^"]*"|`#\/[^`]*`/g, '')) },
  { id: 'rgb-literal', hint: 'use color-mix(in srgb, var(--token) N%, transparent) or a shadow/scrim token',
    test: (l) => /\brgba?\(\s*\d/.test(l) },
  { id: 'font-family', hint: 'use font-sans, font-heading or font-display, or the matching CSS variable',
    test: (l) => /\bInter\b|Chakra Petch|\bOutfit\b|Audiowide|Space Grotesk|Hanken Grotesk|IBM Plex Mono|system-ui|sans-serif|monospace/.test(l) },
  { id: 'font-size', hint: 'use var(--text-3xs … --text-display) or text-3xs … text-display',
    test: (l) => /font(?:-size)?\s*:[^;'"]*\b\d+(?:\.\d+)?px/.test(l) || /fontSize\s*:\s*['"]?\d/.test(l) || /text-\[\d/.test(l)
      || /text-\[length:(?!inherit\])/.test(l) || /\bfontSize=\{?['"]?\d/.test(l) },
  { id: 'line-height', hint: 'use var(--leading-none … --leading-loose | --leading-row-sm | --leading-row) or leading-*',
    test: (l) => /line-height\s*:\s*(?!var\(|inherit|normal)[\d.]/.test(l) || /lineHeight\s*:\s*['"]?[\d.]/.test(l) || /leading-\[/.test(l) || /\btext-[\w-]+\/\[[\d.]/.test(l)
      || /var\(--text-[\w-]+\)\s*\/\s*[\d.]/.test(l) || /font\s*:[^;'"]*\/\s*[\d.]+(?:px)?\s/.test(l) },
  { id: 'letter-spacing', hint: 'use var(--tracking-*) or tracking-*',
    test: (l) => /letter-spacing\s*:\s*(?!var\(|normal|0[;'"\s])[-.\d]/.test(l) || /letterSpacing\s*:\s*['"]?[-.\d]/.test(l) || /tracking-\[/.test(l)
      || /\bls:\s*['"][-.\d]+em/.test(l) },
  { id: 'font-weight', hint: 'weights are 400, 500, 600 or 700 only',
    test: (l) => /\b(?:font-weight\s*:\s*|fontWeight\s*:\s*['"]?|font\s*:\s*)(?!400|500|600|700)[1-9]\d\d\b/.test(l) },
  { id: 'radius', hint: 'use var(--radius-xs … --radius-4xl) or rounded-*; 50% and 0 are fine',
    test: (l) => /border-radius\s*:\s*(?![^;'"]*var\()[^;'"]*\d+(?:\.\d+)?px/.test(l) || /borderRadius\s*:\s*['"]?\d*[1-9]/.test(l) || /rounded-\[\d/.test(l) || /rounded-\[(?:min|calc)\(/.test(l) },
  { id: 'shadow', hint: 'use var(--shadow-float | --shadow-menu | --shadow-sheet) or shadow-* utilities',
    test: (l) => /box-shadow\s*:\s*(?!none|inset 0 0 0 [12]px var|var\()[^;'"]*\d+px \d+px/.test(l) || /boxShadow\s*:\s*['"`](?!none|var\()[^'"`]*\d+px \d+px/.test(l) },
  { id: 'cn-import', hint: 'import { cn } from "@/lib/utils" — it knows the DS theme (text-ui, rounded-xs …)',
    test: (l, f) => isTsx(f) && f !== 'lib/utils.ts' && /from\s+['"]cn['"]/.test(l) },
  { id: 'tw-palette', hint: 'Tailwind default palette colours are not DS tokens; use bg-scrim, bg-primary-hover, text-foreground …',
    test: (l) => /(?<![\w-])(?:[a-z]+:)*(?:bg|text|border|ring|outline|fill|stroke|from|to|via|shadow|decoration|divide|accent|caret)-(?:black|white|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})(?:\/\d+)?(?![\w-])/.test(l) },
  { id: 'tw-shadow', hint: 'elevation is shadow-float, shadow-menu or shadow-sheet (or shadow-none)',
    test: (l) => /(?<![\w-])(?:[\w-]+:)*shadow-(?:2xs|xs|sm|md|lg|xl|2xl|inner)(?![\w-])/.test(l) || /(?<![\w-])(?:[\w-]+:)*shadow-\[/.test(l) },
  { id: 'border-width', hint: 'borders are 1px (border) or 2px (border-2); no fractional or arbitrary widths',
    test: (l) => /(?<![\w-])(?:[\w-]+:)*border(?:-[trblxyse])?-\[\d/.test(l) || /\b\d*\.\d+px solid/.test(l)
      || /\bborder(?:-(?:left|right|top|bottom))?(?:-width)?\s*:\s*[3-9]px/.test(l) || /\bborder(?:Left|Right|Top|Bottom)?(?:Width)?\s*:\s*['"][3-9]px/.test(l) },
  { id: 'tw-arbitrary-px', hint: 'use the spacing scale (p-3, gap-1.5, size-7 …); 1px hairlines and sizes over 64px may stay arbitrary',
    test: (l) => [...l.matchAll(/(?<![\w-])(?:[\w-]+:)*-?(p[xytrblse]?|m[xytrblse]?|gap(?:-[xy])?|space-[xy]|w|h|size|min-[wh]|max-[wh]|top|left|right|bottom|inset(?:-[xy])?|translate-[xy])-\[(-?\d+(?:\.\d+)?)px\]/g)]
      .some((m) => { const n = Math.abs(+m[2]); return n !== 1 && n !== 0 && !(/^(w|h|size|min-[wh]|max-[wh])$/.test(m[1]) && n > 64); }) },
  { id: 'motion', hint: 'use duration-(--duration-fast | base | slow | slower | slowest | loop) and ease-(--ease-standard | emphasized | out); in CSS var(--duration-*) var(--ease-*)',
    test: (l, f) => RAW_TIME.test(l) || (isTsx(f) ? classStrings(l, f).some((str) => TW_MOTION.test(str)) : /@apply[^;]*/.test(l) && TW_MOTION.test(l)) },
  { id: 'breakpoint', hint: 'use the console breakpoints: narrow: compact: mid: full: (and max-narrow: …); in CSS @media (width < theme(--breakpoint-compact))',
    test: (l, f) => f.endsWith('.css') ? CSS_PX_MEDIA.test(l) || (/@apply/.test(l) && TW_BREAKPOINT.test(l)) : TW_BREAKPOINT.test(l.replace(/\/\/.*$/, '')) && /["'`]/.test(l) },
  { id: 'important-css', hint: `!important in ${appCss} needs a comment on the same line that gives the reason (/* … */)`,
    test: (l, f) => f === appCss && /!important/.test(l) && !/\/\*.*\*\//.test(l) },
  { id: 'offset-px', hint: 'sideOffset, alignOffset and collisionPadding take space(n) or DEFAULT_SIDE_OFFSET from @/lib/layout, not a number',
    // A JSX prop (sideOffset={4}), a default parameter (sideOffset = 4) or an object key (sideOffset: 4). 0 is fine outside JSX.
    test: (l, f) => isTsx(f) && /\b(?:sideOffset|alignOffset|collisionPadding)(?:=\{\s*-?\d|\s*[=:]\s*-?[1-9])/.test(l) },
  { id: 'bare-rounded', hint: 'bare rounded is not a DS radius: use rounded-xs … rounded-xl, rounded-4xl or rounded-full',
    test: (l, f) => isTsx(f) && classStrings(l, f).some((str) => classWords(str).some((w) => /^(?:[^\s:]+:)*rounded$/.test(w))) },
  { id: 'hand-built-divider', hint: 'a 1px line made from a <div> or <span> is a divider: use <Separator orientation="horizontal | vertical" />',
    test: (l, f) => isTsx(f) && /<(?:div|span|hr)\b[^>]*\bclassName=[^>]*?(?<=["'`{\s(])[hw]-px(?![\w-])/.test(l) },
  { id: 'grid-px', hint: 'grid tracks use the spacing scale: grid-cols-[--spacing(4)_minmax(0,1fr)] or calc(var(--spacing) * 4)',
    test: (l) => /grid-(?:cols|rows)-\[[^\]]*\d+px/.test(l) || /grid-template-(?:columns|rows)\s*:[^;'"]*\b\d+px/.test(l) || /gridTemplate(?:Columns|Rows)\s*:\s*['"][^'"]*\b\d+px/.test(l) },
  { id: 'calc-px', hint: 'inside calc() use --spacing(n) / calc(var(--spacing) * n), not px',
    // Also catches _2px and -2px (Tailwind writes a space in calc() as _). 1px hairlines are fine.
    test: (l) => /\[[^\]\s]*calc\([^\]\s]*?(?<![\d.])(?:[2-9]|\d{2,})(?:\.\d+)?px/.test(l) },
  { id: 'z-index', hint: 'use a layer token: z-(--z-raised | --z-sticky | --z-overlay | --z-map-*); in CSS z-index: var(--z-*)',
    test: (l) => RAW_Z.test(l) },
  { id: 'motion-js', hint: 'script motion reads a token: getComputedStyle(…).getPropertyValue("--duration-fast"), not a number of ms or an easing string',
    test: (l, f) => appDirs.some((d) => f.startsWith(d + '/')) && isTsx(f) && JS_MOTION.test(l) },
  { id: 'text-shadow', hint: 'text-shadow offsets come from the spacing scale and colours from tokens',
    test: (l) => /text-shadow\s*:\s*(?!none)[^;'"]*\d+px/.test(l) || /textShadow\s*:\s*['"`](?!none)[^'"`]*\d+px/.test(l) },
  { id: 'font-shorthand-leading', hint: 'the font shorthand resets line-height: write font: 600 var(--text-ui)/var(--leading-normal) var(--font-sans)',
    test: (l) => /\bfont\s*:\s*(?:italic\s+)?\d{3}\s+(?:italic\s+)?var\(--text-[\w-]+\)\s+var\(--font/.test(l) },
  { id: 'numeric-style', hint: 'size and position values in style objects come from tokens: calc(var(--spacing) * n)',
    test: (l) => /\b(?:width|height|minWidth|maxWidth|minHeight|maxHeight|top|left|right|bottom)\s*:\s*-?(?:[2-9]|\d{2,})(?:\.\d+)?\s*[,}]/.test(l)
      || /\b(?:top|left|right|bottom|width|height)\s*:\s*[\w.]+\s*\*\s*\d/.test(l) },
  { id: 'hand-built-control', hint: 'use Accordion for disclosure, Button/Pressable for clicks, Command for listboxes',
    test: (l, f) => isTsx(f) && (/<(?:details|summary)\b/.test(l) || /<(?:div|span|li)\b[^>]*\bon(?:Click|DoubleClick)=/.test(l) || /role=["']option["']/.test(l)) },
  { id: 'inline-spacing', hint: 'use calc(var(--spacing) * n) for padding, margin and gap; 1px hairlines are fine',
    test: (l) => /\b(?:padding|margin|gap|row-gap|column-gap)(?:-[a-z]+)?\s*:\s*[^;'"}]*?(?<![\d.])(?:[2-9]|\d{2,}|\d*\.\d+)(?:\.\d+)?px/.test(l)
      || /\b(?:padding|margin|gap|rowGap|columnGap)(?:Top|Right|Bottom|Left|Inline|Block)?\s*:\s*-?(?:[2-9]|\d{2,})\b(?!\s*[%a-z(])/.test(l) },
  { id: 'css-px', hint: 'inside css() and cx() strings use calc(var(--spacing) * n) or a token; only 1px and 2px hairlines may be px',
    test: (l) => [...l.matchAll(/\bc(?:ss|x)\(\s*(["'`])((?:(?!\1).)*)\1/g)].some((m) => [...m[2].matchAll(/(?<![\w.])(\d*\.?\d+)px/g)].some((p) => !['0', '1', '2'].includes(p[1]))) },
  { id: 'tw-arbitrary-rem', hint: 'no rem inside [...]: use the spacing scale (ml-1.25, size-7) or --spacing(n)',
    test: (l) => /\[[^\]\s'"`]*?(?<![a-zA-Z\d.])\d*\.?\d+rem\b[^\]\s'"`]*\]/.test(l) },
  { id: 'important-class', hint: 'no ! (important) modifier on a class: fix the order or the specificity, or add a variant to the component',
    test: (l, f) => isTsx(f) && classStrings(l, f).some((str) => classWords(str).some(isImportant)) },
  { id: 'rounded-none', hint: 'rounded-none removes the DS radius: use shape="square" on Badge, or a component variant',
    test: (l, f) => isTsx(f) && classStrings(l, f).some((str) => classWords(str).some((w) => /^(?:[\w@\[\]&>*=.()/-]+:)*rounded(?:-[a-z]{1,2})?-none$/.test(w))) },
  { id: 'size-override', hint: 'Button, Badge, Input, InputGroup, Toggle, ToggleGroupItem and TabsTrigger get their height from the size prop or a variant, not from h-N or size-N',
    test: (l, f) => isTsx(f) && /<(?:Button|Badge|InputGroup|Input|ToggleGroupItem|Toggle|TabsTrigger)\b[^>]*\bclassName=[^>]*?(?<=["'`{\s(])(?:h|size)-(?:\d|\[)/.test(l) },
  { id: 'inline-svg', hint: `use a lucide-react icon; only DS components, ${appLogo} (logo) and ${appMap} (map drawing) may hold <svg>`,
    test: (l, f) => f.endsWith('.tsx') && !svgAllowed(f) && /<svg\b/.test(l) },
  { id: 'conflict-op-colour', hint: 'a conflict or a disputed value is information quality: use --iq-conflict, never an --op-* colour',
    // The violet token and a CONFLICT constant do not count as the word: they are the right colour.
    // An "unconfirmed" tag is also information quality: flag it when it maps to warn or degraded on this line or the next.
    test: (l, _f, next) => (/conflict|disput/i.test(l.replace(/iq-conflict|\bCONFLICT\b/g, '')) && /--op-degraded|\bop-degraded\b|\bOCHRE\b/.test(l))
      || /\bunconfirmed['"`]?\s*(?:[:?]|===?|,|\)\s*\?)[^,;]{0,40}?(?:['"`](?:warn|degraded)['"`]|--op-degraded|\bop-degraded\b|\bOCHRE\b)/.test(l + '\n' + next) },
  { id: 'raw-control', hint: 'use Button, Input, Textarea, Select, Checkbox, RadioGroup, Toggle(Group), Tabs from @/components/ui',
    test: (l, f) => isTsx(f) && /<(button|input|textarea|select)\b/.test(l) },
];

function walk(dir: string, out: string[] = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx?|css)$/.test(name)) out.push(p);
  }
  return out;
}

const findings: string[] = [];
const allowed: string[] = [];
for (const file of walk(root)) {
  const rel = relative(root, file);
  if (exempt.some((e) => rel === e || rel.startsWith(e))) continue;
  if (/check-[\w-]+\.ts$|\.json$/.test(rel)) continue;
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    const code = line.replace(/\/\/(?!.*ds-allow).*$/, '');
    for (const r of rules) {
      if (rel.startsWith(dsComponents) && r.id === 'raw-control') continue;
      if (!r.test(code, rel, (lines[i + 1] ?? '').replace(/\/\/(?!.*ds-allow).*$/, ''))) continue;
      const where = `${rel}:${i + 1}`;
      const allow = /ds-allow:\s*(.+)/.exec(line) ?? /ds-allow:\s*(.+)/.exec(lines[i - 1] ?? '');
      if (allow) allowed.push(`${where} [${r.id}] ${allow[1].replace(/\s*\*\/.*$|\s*\}$/, '').trim()}`);
      else findings.push(`${where} [${r.id}] ${line.trim().slice(0, 140)}\n    → ${r.hint}`);
    }
  });
}

// Classes in the app CSS that no TSX/TS file mentions any more.
const css = (existsSync(join(root, appCss)) ? readFileSync(join(root, appCss), 'utf8') : '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^@(reference|import)\s.*$/gm, '');
// A class counts as used only when it is a word inside a string on a line that sets a class
// (className=, cn(), cx() …), so "tab" in role="tab" or in a comment does not keep .tab alive.
const tokens = new Set<string>();
// Docs in design-system/ do not keep a class alive: only app code counts.
for (const f of walk(root).filter((p) => isTsx(p) && !relative(root, p).startsWith('design-system/'))) {
  for (const line of readFileSync(f, 'utf8').split('\n')) {
    if (!/class/i.test(line)) continue;
    for (const m of line.matchAll(/["'`]([^"'`]*)["'`]/g)) for (const t of m[1].replace(/\$\{/g, ' ').split(/\s+/)) tokens.add(t);
  }
}
const classes = new Set([...css.matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1]).filter((c) => c !== 'lng'));
const allSrc = walk(root).map((f) => readFileSync(f, 'utf8')).join('\n');
const frames = [...css.matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]);
const dead = [...[...classes].filter((c) => !tokens.has(c)), ...frames.filter((k) => allSrc.split(k).length < 3).map((k) => '@keyframes ' + k)].sort();

// Classes in app code markup that no CSS defines: not a Tailwind utility, and no rule in the app CSS or index.css.
// Hooks: classes that only JS or a parent selector reads on purpose. Add one here with a reason.
const hooks = new Set(['group', 'peer', 'dark']);
const indexCss = readFileSync(join(root, 'index.css'), 'utf8');
const tw = await __unstable__loadDesignSystem(indexCss, { base: root });
const defined = new Set([...(css + indexCss.replace(/\/\*[\s\S]*?\*\//g, '')).matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((m) => m[1]));
const uses: { word: string; where: string; line: string; allow?: string }[] = [];
for (const file of appDirs.flatMap((d) => walk(join(root, d))).filter((p) => p.endsWith('.tsx'))) {
  const rel = relative(root, file);
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    const allow = /ds-allow:\s*(.+)/.exec(line) ?? /ds-allow:\s*(.+)/.exec(lines[i - 1] ?? '');
    for (const str of classNameStrings(line.replace(/\/\/(?!.*ds-allow).*$/, ''))) for (const word of classWords(str)) {
      if (/^[a-z][\w-]*$/.test(word) && !hooks.has(word) && !defined.has(word)) uses.push({ word, where: `${rel}:${i + 1}`, line, allow: allow?.[1] });
    }
  });
}
const known = tw.candidatesToCss([...new Set(uses.map((u) => u.word))]);
const isUtility = new Map([...new Set(uses.map((u) => u.word))].map((w, i) => [w, !!known[i]]));
for (const u of uses) {
  if (isUtility.get(u.word)) continue;
  if (u.allow) allowed.push(`${u.where} [missing-css] ${u.allow.replace(/\s*\*\/.*$|\s*\}$/, '').trim()}`);
  else findings.push(`${u.where} [missing-css] "${u.word}" has no CSS: ${u.line.trim().slice(0, 100)}\n    → define it in ${appCss}, use Tailwind utilities, or remove it`);
}

// Tokens defined in an @theme block of index.css that nothing uses. A warning, not a violation.
// A token counts as used when code outside index.css (or an index.css rule outside @theme) names it
// as --name, var(--name) or its Tailwind utility. Docs in design-system/ do not count. "initial" removes a default: skip it.
const themeBlocks = [...indexCss.matchAll(/@theme\b[^{]*\{([\s\S]*?)\n\}/g)];
const themeTokens = themeBlocks.flatMap((m) => [...m[1].replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--[\w-]+?)\s*:\s*([^;]*);/g)])
  .filter((m) => !m[1].includes('*') && !m[1].startsWith('--default-') && m[2].trim() !== 'initial' && !/--line-height$/.test(m[1])).map((m) => m[1]);
const corpus = [
  ...walk(root).filter((p) => { const r = relative(root, p); return r !== 'index.css' && !r.startsWith('design-system/'); }).map((p) => readFileSync(p, 'utf8')),
  indexCss.replace(/@theme\b[^{]*\{[\s\S]*?\n\}/g, ''),
].join('\n');
const COLOUR_PREFIX = '(?:bg|text|border(?:-[trblxyse])?|ring|ring-offset|outline|fill|stroke|from|to|via|shadow|decoration|divide|accent|caret|placeholder)';
const utilityFor: [RegExp, (s: string) => string][] = [
  [/^--color-(.+)/, (s) => `${COLOUR_PREFIX}-${s}`], [/^--text-(.+)/, (s) => `text-${s}`], [/^--font-weight-(.+)/, (s) => `font-${s}`],
  [/^--font-(.+)/, (s) => `font-${s}`], [/^--leading-(.+)/, (s) => `leading-${s}`], [/^--tracking-(.+)/, (s) => `tracking-${s}`],
  [/^--radius-(.+)/, (s) => `rounded(?:-[trblse]{1,2})?-${s}`], [/^--shadow-(.+)/, (s) => `shadow-${s}`], [/^--ease-(.+)/, (s) => `ease-${s}`],
  [/^--breakpoint-(.+)/, (s) => `(?:max-)?${s}:`], [/^--border-width-(.+)/, (s) => `border-${s}`],
];
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const unusedTokens = themeTokens.filter((name) => {
  if (new RegExp(`${esc(name)}(?![\\w-])`).test(corpus)) return false;
  for (const [re, util] of utilityFor) {
    const m = re.exec(name);
    if (m) return !new RegExp(`(?<![\\w-])(?:[^\\s:"'\`]+:)*${util(m[1])}(?![\\w-])`).test(corpus);
  }
  return true;
}).sort();

// cva variant values that app code uses but the DS docs (examples.tsx) do not show. A warning, not a violation.
// Each cva table in components/ui belongs to a component: buttonVariants → Button. toggleVariants also styles ToggleGroup(Item).
const uiDir = join(root, 'components/ui');
const cvaKeys = new Map<string, Set<string>>(); // "Button.size" → values
const aliases: Record<string, string[]> = { Toggle: ['ToggleGroup', 'ToggleGroupItem'] };
for (const name of readdirSync(uiDir)) {
  const src = readFileSync(join(uiDir, name), 'utf8');
  for (const m of src.matchAll(/const (\w+)Variants = cva\(/g)) {
    const comp = m[1][0].toUpperCase() + m[1].slice(1);
    const at = src.indexOf('variants:', m.index);
    if (at < 0) continue;
    // The text of the variants: { … } object, found by brace depth.
    let depth = 0, i = src.indexOf('{', at), j = i;
    for (; j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}' && --depth === 0) break; }
    const body = src.slice(i + 1, j);
    for (const k of body.matchAll(/^\s{0,8}(\w+):\s*\{([\s\S]*?)^\s{0,8}\},?$/gm)) {
      const values = new Set([...k[2].matchAll(/^\s*["']?([\w-]+)["']?\s*:/gm)].map((v) => v[1]));
      for (const c of [comp, ...(aliases[comp] ?? [])]) cvaKeys.set(`${c}.${k[1]}`, values);
    }
  }
}
/** "Component.key=value" for each literal variant prop in a source text: the prop belongs to the nearest <Component before it. */
function variantUses(src: string) {
  const out = new Map<string, number>();
  // key="value", or every quoted value in key={a ? 'value' : 'other'}.
  for (const m of src.matchAll(/\b(\w+)=(?:["']([\w-]+)["']|\{([^{}]*)\})/g)) {
    const tag = [...src.slice(Math.max(0, m.index - 600), m.index).matchAll(/<([A-Z]\w*)\b/g)].pop()?.[1];
    const values = cvaKeys.get(`${tag}.${m[1]}`);
    if (!tag || !values) continue;
    const found = m[2] ? [m[2]] : [...(m[3] ?? '').matchAll(/["']([\w-]+)["']/g)].map((v) => v[1]);
    for (const v of found.filter((v) => v !== 'default' && values.has(v))) {
      const id = `${tag}.${m[1]}=${v}`;
      out.set(id, (out.get(id) ?? 0) + 1);
    }
  }
  return out;
}
const documented = variantUses(readFileSync(join(root, 'design-system/examples.tsx'), 'utf8'));
const appUses = new Map<string, string>();
for (const file of appDirs.flatMap((d) => walk(join(root, d))).filter((p) => p.endsWith('.tsx'))) {
  for (const id of variantUses(readFileSync(file, 'utf8')).keys()) if (!appUses.has(id)) appUses.set(id, relative(root, file));
}
const undocumented = [...appUses].filter(([id]) => !documented.has(id)).map(([id, f]) => `${id} (${f})`).sort();

console.log(`Opt-outs (${allowed.length}):`);
for (const a of allowed) console.log('  ' + a);
console.log(`\nUnused ${appCss} classes (${dead.length}): ${dead.join(', ') || 'none'}`);
console.log(`\nUnused tokens (${unusedTokens.length}, warning only): ${unusedTokens.join(', ') || 'none'}`);
console.log(`\nVariants without docs in examples.tsx (${undocumented.length}, warning only): ${undocumented.join(', ') || 'none'}`);
console.log(`\nViolations (${findings.length}):`);
for (const f of findings) console.log('  ' + f);
if (findings.length || dead.length) process.exit(1);
console.log('\nDesign system check passed.');
