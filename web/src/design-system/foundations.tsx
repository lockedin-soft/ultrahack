import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  AlertTriangleIcon, BellIcon, CheckCircle2Icon, CircleHelpIcon, FlameIcon, GaugeIcon, MapPinIcon, PhoneIcon,
  SearchIcon, SettingsIcon, UserIcon, ZapIcon,
} from 'lucide-react';
import { Wordmark } from '@/app/icons';
import type { DocEntry } from './DesignSystem';

/** Reads the live value of a CSS custom property, so the page always shows what index.css defines. */
function useToken(name: string) {
  const [value, setValue] = useState('');
  useEffect(() => { setValue(getComputedStyle(document.documentElement).getPropertyValue(name).trim()); }, [name]);
  return value;
}

function Swatch({ token, note }: { token: string; note?: string }) {
  const value = useToken(token);
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="h-16 border-b border-border" style={{ background: `var(${token})` }} />
      <div className="p-2.5">
        <div className="text-xs text-foreground">{token}</div>
        <div className="text-xs text-muted-foreground uppercase">{value}</div>
        {note && <div className="mt-1 text-xs text-muted-foreground">{note}</div>}
      </div>
    </div>
  );
}

function SwatchGrid({ tokens }: { tokens: [string, string?][] }) {
  return <div className="grid grid-cols-2 gap-3 narrow:grid-cols-3 compact:grid-cols-4">{tokens.map(([t, n]) => <Swatch key={t} token={t} note={n} />)}</div>;
}

function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-left text-sm">
        <thead className="bg-strip text-muted-foreground"><tr>{head.map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-border">{r.map((c, j) => <td key={j} className="px-3 py-2 align-middle">{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export const foundations: DocEntry[] = [
  {
    slug: 'principles',
    title: 'Principles',
    description: 'The rules behind every screen. The console is a control room: calm by default, loud only when something is wrong.',
    sections: [{
      body: (
        <div className="grid gap-3 narrow:grid-cols-2">
          {[
            ['Dark only', 'The app has one theme. color-scheme is dark and there is no light mode.'],
            ['Interface colours', 'Use neutral colours for the interface. Use primary for key controls, the user avatar and notification counts. Use status colours for states. Timeline icons can use source colours.'],
            ['Normal stays quiet', 'Following ISA-101, a normal state is a muted sage. Alarms get the contrast.'],
            ['Conflict is not an alarm', 'Information quality uses a ring style and one violet (--iq-conflict). Never use --op-* colours for a conflict or a disputed value.'],
            ['Filled controls', 'Interactive elements have a filled background so they stand apart from flat panels.'],
            // ds-allow: the principle names the font family as text
            ['Tabular figures for data', 'Use the .t class for times, readings and counts. Inter uses tabular figures to align the numbers.'],
          ].map(([t, d]) => (
            <div key={t} className="tile rounded-lg p-4">
              <div className="mb-1.5 text-2xs leading-row-sm font-bold tracking-wide uppercase text-muted-foreground">{t}</div>
              <p className="text-sm">{d}</p>
            </div>
          ))}
        </div>
      ),
    }],
  },
  {
    slug: 'colors',
    title: 'Colors',
    description: 'Use neutral colours and primary for the interface. Use status colours for states. Use source colours on Timeline icons only. All values come from index.css.',
    sections: [
      {
        title: 'Surfaces',
        description: 'Flat panels sit on the background. Header strips and tiles are one step lighter.',
        body: <SwatchGrid tokens={[['--background', 'App background'], ['--card', 'Panel'], ['--strip', 'Panel header strip'], ['--tile', 'Tile inside a panel'], ['--popover', 'Menus, popovers'], ['--muted', 'Quiet fill'], ['--secondary', 'Control fill'], ['--accent', 'Hover fill']]} />,
      },
      {
        title: 'Text and lines',
        description: 'Text uses one ramp, from strongest to faintest. Never write a grey hex value: pick the step.',
        body: <SwatchGrid tokens={[['--foreground', 'Primary text'], ['--text-secondary', 'Body text in rows'], ['--text-tertiary', 'Controls at rest'], ['--muted-foreground', 'Meta, labels'], ['--text-faint', 'Placeholders, disabled'], ['--border', 'Hairline'], ['--line-strong', 'Strong line, control border'], ['--input', 'Input border'], ['--ring', 'Focus ring'], ['--primary', 'Primary controls, user avatar and notification counts'], ['--primary-hover', 'Primary fill on hover'], ['--primary-foreground', 'Text on primary'], ['--accent-strong', 'Hover on accent']]} />,
      },
      {
        title: 'Text on surfaces',
        description: 'shadcn pairs each surface with a text colour. In this theme they all resolve to the text ramp.',
        body: <SwatchGrid tokens={[['--card-foreground', 'Text on card'], ['--popover-foreground', 'Text on popover'], ['--secondary-foreground', 'Text on control fill'], ['--accent-foreground', 'Text on hover fill']]} />,
      },
      {
        title: 'Operational state',
        description: <>Maps to the data model field <code className="text-foreground">common_state.operational_state</code>. Tailwind: <code className="text-foreground">text-op-out</code>, <code className="text-foreground">bg-op-degraded</code> and so on.</>,
        body: <SwatchGrid tokens={[['--op-out', 'Out of service'], ['--op-out-foreground', 'Out: text'], ['--op-degraded', 'Degraded'], ['--op-degraded-foreground', 'Degraded: text'], ['--op-normal', 'Normal (quiet)'], ['--op-normal-foreground', 'Normal: text'], ['--op-unknown', 'Unknown'], ['--op-info', 'Crew en route'], ['--destructive', 'Destructive action']]} />,
      },
      {
        title: 'Information quality',
        description: <>Maps to the data model certainty. A conflict is violet, so nobody reads it as an alarm. Use <code className="text-foreground">--iq-conflict</code> for a conflict, a disputed value and its map mark (dashed violet ring). Use <code className="text-foreground">--iq-ring</code> for the focus and selection ring on a conflict side (Item variant="conflict"). Tailwind: <code className="text-foreground">text-iq-conflict</code>, <code className="text-foreground">ring-iq-ring</code>.</>,
        body: <SwatchGrid tokens={[['--iq-conflict', 'Conflict, disputed value'], ['--iq-ring', 'Focus and selection ring on a conflict side']]} />,
      },
      {
        title: 'Timeline sources',
        description: 'Apply source colours to the icon and its square tile. Use the medium corner radius. Keep the source name visible. System entries and work orders use neutral colours.',
        body: <SwatchGrid tokens={[['--source-whatsapp', 'WhatsApp'], ['--primary', 'Calls and voice notes'], ['--source-message', 'SMS and chat'], ['--source-email', 'Email'], ['--source-sensor', 'Telemetry and photo evidence']]} />,
      },
      {
        title: 'Map and overlays',
        description: <>The basemap is MapLibre GL with OpenStreetMap data from a Protomaps extract. <code className="text-foreground">map-style.ts</code> reads these tokens at runtime and paints land, water and rivers with them. Roads use <code className="text-foreground">--muted</code> and <code className="text-foreground">--accent</code>, railways <code className="text-foreground">--border</code>, and country borders <code className="text-foreground">--line-strong</code>. The basemap has no labels: the console draws its own.</>,
        body: <SwatchGrid tokens={[['--map-water', 'Sea, lakes and the map background'], ['--map-land', 'Land on the basemap'], ['--map-river', 'Rivers and streams'], ['--map-road-minor', 'Minor roads'], ['--map-road-major', 'Major roads'], ['--map-road-highway', 'Motorways'], ['--map-rail', 'Railways'], ['--map-boundary', 'Country and state borders'], ['--map-label-sea', 'Sea names on the map'], ['--scrim', 'Modal backdrop']]} />,
      },
      {
        title: 'Transparency',
        description: <>For a tint of a token, mix it: <code className="text-foreground">color-mix(in srgb, var(--op-out) 18%, transparent)</code>, or in Tailwind <code className="text-foreground">bg-op-out/18</code>. Never write rgba() with raw numbers.</>,
      },
      {
        title: 'Usage',
        preview: (
          <div className="flex flex-wrap gap-4 text-sm">
            {/* ds-allow: the status swatches show each colour once; the conflict swatch uses iq-conflict */}
            {[['op-out', 'Out'], ['op-degraded', 'Degraded'], ['op-normal', 'Normal'], ['op-unknown', 'Unknown'], ['iq-conflict', 'Conflict']].map(([c, l]) => (
              <span key={c} className="inline-flex items-center gap-2"><span className="size-2.5 rounded-full" style={{ background: `var(--${c})` }} />{l}</span>
            ))}
            <span className="inline-flex items-center gap-2"><span className="size-2.5 rounded-full border border-dashed border-iq-conflict" />Disputed (map mark)</span>
            <span className="inline-flex items-center gap-2 rounded-sm px-1.5 ring-1 ring-iq-ring">Selected conflict side</span>
          </div>
        ),
        code: `<span className="size-2.5 rounded-full bg-op-degraded" />
<span className="text-op-out">Out of service</span>
<span className="ring-1 ring-iq-conflict text-iq-conflict">Conflict</span>
<Item variant="conflict" data-selected="true">…</Item>  {/* ring-iq-ring */}`,
      },
    ],
  },
  {
    slug: 'typography',
    title: 'Typography',
    // ds-allow: the docs name the font family as text
    description: 'Use Chakra Petch for headings and the wordmark. Use Inter for body text, controls and figures. Card screens that follow the card design (the incident dashboard) use Outfit for all their text.',
    sections: [
      {
        title: 'Families',
        body: (
          <Table head={['Token', 'Family', 'Sample']} rows={[
            // ds-allow: the type table names the font family as text
            [<code>font-sans</code>, 'Inter 400–700', <span className="font-sans text-base">LNG terminal</span>],
            // ds-allow: the type table names the font family as text
            [<code>font-heading</code>, 'Chakra Petch 400', <span className="font-heading text-base font-normal">Decisions</span>],
            // ds-allow: the type table names the font family as text
            [<code>.t</code>, 'Inter 600 with tabular figures', <span className="t text-base">14:38:12 · 12.4 bar</span>],
            // ds-allow: the type table names the font family as text
            [<code>font-display</code>, 'Outfit 400–700 with tabular figures. Put font-display-scope on a screen root: its text, headings and .t then use Outfit', <span className="font-display-scope text-base font-medium">Conductor down across the E40 · <span className="t">15:50</span></span>],
          ]} />
        ),
      },
      {
        title: 'Scale',
        // ds-allow: the docs show the font shorthand with tokens as an example
        description: <>Every font size in the app is one of these tokens. In CSS: <code className="text-foreground">font: 600 var(--text-ui)/var(--leading-normal) var(--font-sans)</code> (always give the line height: the font shorthand resets it to normal). Each size token has a paired default line height (<code className="text-foreground">--text-ui--line-height</code> and so on), which Tailwind applies with the size. Override it with a leading-* token, never with text-ui/[1.4].</>,
        body: (
          <div className="divide-y divide-border rounded-lg border border-border">
            {[
              ['--text-counter · 52', 't text-counter', '02:47:13'],
              ['--text-display · 28', 'text-display font-semibold', '14:38'],
              ['--text-wordmark · 24', 'font-heading text-wordmark', 'Axiom'],
              ['--text-title · 22', 'text-title font-semibold', 'Decisions'],
              ['--text-xl · 20', 'text-xl font-semibold', 'Detail title'],
              ['--text-lg · 18', 'text-lg font-semibold', 'Large label'],
              ['--text-md · 17', 'text-md font-bold', 'Event and section title'],
              ['--text-base · 16', 'text-base font-semibold', 'Card title'],
              ['--text-sm · 14', 'text-sm', 'Body and controls'],
              ['--text-ui · 13', 'text-ui', 'Dense UI text, rows, menus'],
              ['--text-xs · 12', 'text-xs text-muted-foreground', 'Meta and captions'],
              ['--text-2xs · 11', 'text-2xs font-semibold', 'Badges and keycaps'],
              ['--text-3xs · 10', 'text-3xs', 'Map labels, tiny counters'],
              ['section label', 'text-2xs leading-row-sm font-bold tracking-wide uppercase text-muted-foreground', 'Section label in a tile'],
              ['.t text-sm', 't text-sm', 'PT-4102 · 12.4 bar'],
            ].map(([label, cls, sample]) => (
              <div key={label} className="flex items-baseline gap-4 px-4 py-3">
                <code className="w-44 shrink-0 text-xs text-muted-foreground">{label}</code>
                <span className={cls}>{sample}</span>
              </div>
            ))}
          </div>
        ),
      },
      {
        title: 'Weights',
        description: 'Four weights only. Any other value fails npm run check:ds.',
        body: (
          <Table head={['Token', 'Value', 'Sample']} rows={[['normal', '400'], ['medium', '500'], ['semibold', '600'], ['bold', '700']].map(([t, v]) => [
            <code>--font-weight-{t}</code>, <span className="text-muted-foreground">{v}</span>,
            <span className="text-sm" style={{ fontWeight: `var(--font-weight-${t})` }}>Valve BV-04 closed</span>])} />
        ),
      },
      {
        title: 'Line height',
        description: <>Unitless steps for text blocks. Fixed rows (<code className="text-foreground">--leading-row-sm</code>, <code className="text-foreground">--leading-row</code>) where a time and a title must line up across columns.</>,
        body: (
          <Table head={['Token', 'Value', 'Sample']} rows={[
            ['none', '1'], ['tight', '1.2'], ['snug', '1.3'], ['normal', '1.4'], ['relaxed', '1.5'], ['loose', '1.6'], ['row-sm', '18px'], ['row', '24px'],
          ].map(([t, v]) => [<code>--leading-{t}</code>, <span className="text-muted-foreground">{v}</span>,
            <span className="block max-w-56 text-ui" style={{ lineHeight: `var(--leading-${t})` }}>Pressure dropped to 9.8 bar at 14:31 on train A.</span>])} />
        ),
      },
      {
        title: 'Letter spacing',
        body: (
          <Table head={['Token', 'Value', 'Use']} rows={[
            ['tighter', '-0.015em', 'Screen titles'], ['tight', '-0.01em', 'Section and card titles'],
            ['wide', '0.01em', 'Tabular readouts and uppercase labels'], ['widest', '0.2em', 'Sea names on the map'], ['spaced', '0.4em', 'Land names on the map'],
          ].map(([t, v, u]) => [<code>--tracking-{t}</code>, <span className="text-muted-foreground">{v}</span>,
            <span className="text-sm" style={{ letterSpacing: `var(--tracking-${t})` }}>{u}</span>])} />
        ),
      },
      {
        title: 'Map glyphs',
        description: 'Letters inside map marker tiles are sized to the tile, below the reading scale. Use these only in map markers.',
        body: (
          <div className="flex items-end gap-6">
            {[['--text-glyph-1', 'UGS', 22], ['--text-glyph-2', 'CS', 16], ['--text-glyph-3', 'H', 20]].map(([t, g, sz]) => (
              <div key={t as string} className="flex flex-col items-center gap-2">
                <span className="flex items-center justify-center border-(length:--border-width-emphasis) border-op-normal font-semibold" style={{ width: sz as number, height: sz as number, fontSize: `var(${t})`, lineHeight: 'var(--leading-none)' }}>{g}</span>
                <code className="text-xs">{t}</code>
              </div>
            ))}
          </div>
        ),
      },
      {
        title: 'Section label',
        description: 'A small, bold, uppercase label for a section inside a tile. It is a set of utilities, not a class of its own.',
        preview: <div className="tile w-64 rounded-lg p-4"><div className="mb-2 text-2xs leading-row-sm font-bold tracking-wide uppercase text-muted-foreground">Pressure</div><div className="t text-display">12.4 bar</div></div>,
        code: `<div className="tile rounded-lg p-4">
  <div className="text-2xs leading-row-sm font-bold tracking-wide uppercase text-muted-foreground">Pressure</div>
  <div className="t text-display">12.4 bar</div>
</div>`,
      },
    ],
  },
  {
    slug: 'radius',
    title: 'Radius',
    description: <>All radii derive from <code>--radius</code> (0.375rem): <code>--radius-xs</code> to <code>--radius-xl</code>, and <code>--radius-4xl</code> for pills. Tailwind's rounded-2xl and rounded-3xl are removed. Keep corners small: the console is a technical tool.</>,
    sections: [{
      body: (
        <div className="grid grid-cols-3 gap-4 narrow:grid-cols-5">
          {[['rounded-xs', '× 0.35'], ['rounded-sm', '× 0.6'], ['rounded-md', '× 0.8'], ['rounded-lg', '× 1'], ['rounded-xl', '× 1.4'], ['rounded-4xl', '× 2.6'], ['rounded-full', 'pill']].map(([c, n]) => (
            <div key={c} className="flex flex-col items-center gap-2">
              <div className={`size-20 border border-line-strong bg-secondary ${c}`} />
              <code className="text-xs">{c}</code>
              <span className="text-xs text-muted-foreground">{n}</span>
            </div>
          ))}
        </div>
      ),
    }],
  },
  {
    slug: 'spacing',
    title: 'Spacing',
    description: <>The Tailwind 4px scale, from <code>--spacing</code> (0.25rem). In Tailwind write p-3 or gap-1.5. In CSS and inline styles write <code>calc(var(--spacing) * 3)</code>. Never write px for padding, margin or gap. Controls are 24–36px high; panels use 12–16px padding. Radix props that take a number of px (sideOffset, alignOffset, collisionPadding) use <code>space(n)</code> or <code>DEFAULT_SIDE_OFFSET</code> from <code>@/lib/layout</code>.</>,
    sections: [
      {
        body: (
          <div className="space-y-2">
            {[1, 1.5, 2, 2.5, 3, 4, 6, 8, 12].map((n) => (
              <div key={n} className="flex items-center gap-4">
                <code className="w-12 text-xs text-muted-foreground">{n}</code>
                <div className="h-3 rounded-sm bg-primary" style={{ width: `calc(var(--spacing) * ${n})` }} />
                <span className="text-xs text-muted-foreground">{n * 4}px</span>
              </div>
            ))}
          </div>
        ),
      },
      {
        title: 'Border width',
        description: <>Hairlines are 1px (<code>border</code>). Focus rings are 3px: <code>focus-visible:ring-3 focus-visible:ring-ring/50</code> (a box-shadow, so the layout does not move). Pressable uses a 2px outline. Checkbox, radio and map marker outlines use <code>--border-width-emphasis</code> (1.5px): <code>border-(length:--border-width-emphasis)</code>.</>,
        body: (
          <div className="flex items-center gap-6">
            {[['border', '1px'], ['border-(length:--border-width-emphasis)', '1.5px'], ['border-2', '2px'], ['ring-3 ring-ring/50', '3px focus ring']].map(([c, v]) => (
              <div key={c} className="flex flex-col items-center gap-2">
                <div className={`size-12 border-foreground ${c}`} />
                <code className="text-xs">{v}</code>
              </div>
            ))}
          </div>
        ),
      },
      {
        title: 'Control heights',
        body: (
          <Table head={['Size', 'Height', 'Use']} rows={[
            ['xs', '24px', 'Inline actions in dense rows'],
            ['sm', '28px', 'Toolbars, panel headers'],
            ['default', '32px', 'Forms and dialogs'],
            ['lg', '36px', 'Main call to action'],
          ]} />
        ),
      },
    ],
  },
  {
    slug: 'elevation',
    title: 'Elevation',
    description: 'Three shadows. Flat panels have none; only things that float above the page cast a shadow.',
    sections: [{
      body: (
        <div className="grid gap-6 narrow:grid-cols-3">
          {[['--shadow-float', 'Controls over the map'], ['--shadow-menu', 'Menus, tooltips, popovers'], ['--shadow-sheet', 'Dialogs and sheets']].map(([t, n]) => (
            <div key={t} className="flex flex-col gap-3">
              <div className="h-24 rounded-lg border border-line-strong bg-popover" style={{ boxShadow: `var(${t})` }} />
              <code className="text-xs">{t}</code>
              <span className="text-xs text-muted-foreground">{n}</span>
            </div>
          ))}
        </div>
      ),
    }],
  },
  {
    slug: 'layers',
    title: 'Layers',
    // ds-allow: the docs name raw z-index values as examples of what not to write
    description: <>Seven z-index tokens set the stacking order. Write <code>z-(--z-raised)</code> in Tailwind and <code>z-index: var(--z-raised)</code> in CSS. Do not write z-10, z-[60] or a number in a style object: check:ds finds them.</>,
    sections: [{
      body: (
        <Table head={['Token', 'Value', 'Use']} rows={[
          ['--z-map-area', '2', 'Filled areas on the map'],
          ['--z-map-marker', '5', 'Map markers, above the areas'],
          ['--z-map-marker-active', '6', 'The selected map marker, above the other markers'],
          ['--z-map-card', '7', 'A card that is fixed to a map marker'],
          ['--z-raised', '10', 'An item that must show above its neighbours: a focused item in a group, a scroll button'],
          ['--z-sticky', '20', 'Sticky headers and bars'],
          ['--z-overlay', '50', 'Dialog, Sheet, DropdownMenu, Popover, Select and Tooltip'],
        ].map(([t, v, u]) => [<code>{t}</code>, <span className="text-muted-foreground">{v}</span>, u])} />
      ),
    }],
  },
  {
    slug: 'motion',
    title: 'Motion',
    description: <>Use short transitions to show a change of state. The app turns off interface animations when the person prefers reduced motion.</>,
    sections: [
      {
        title: 'Durations',
        body: (
          <Table head={['Token', 'Value', 'Use']} rows={[
            ['--duration-fast', '120ms', 'Hover colours, tooltips, menus and surface exits'],
            ['--duration-base', '150ms', 'Tab content, disclosure exits and map marker fades'],
            ['--duration-slow', '220ms', 'Dialog and sheet entry, disclosures, screen changes and the map dock'],
            ['--duration-slower', '320ms', 'Ask AI and other large transitions'],
            ['--duration-slowest', '420ms', 'A long reveal, for example a fade after a map fly-to'],
            ['--duration-loop', '1400ms', 'One cycle of a pulse or a spinner that repeats'],
          ].map(([t, v, u]) => [<code>{t}</code>, <span className="text-muted-foreground">{v}</span>, u])} />
        ),
      },
      {
        title: 'Easing',
        body: (
          <Table head={['Token', 'Value', 'Use']} rows={[
            ['--ease-standard', 'ease', 'Colour and opacity'],
            ['--ease-emphasized', 'cubic-bezier(0.2, 0.8, 0.2, 1)', 'Movement: position and scale'],
            ['--ease-out', 'ease-out', 'Content that comes in and then stops'],
          ].map(([t, v, u]) => [<code>{t}</code>, <span className="text-muted-foreground">{v}</span>, u])} />
        ),
      },
      {
        title: 'Usage',
        description: <>Use <code className="text-foreground">transition-colors</code> for hover states. Use a short fade and small movement for menus and dialogs. Components apply these settings automatically. Use duration and easing tokens for other transitions. Read the tokens with <code className="text-foreground">getComputedStyle</code> in scripts.</>,
        preview: <Button variant="outline" className="duration-(--duration-fast) ease-(--ease-standard)">Hover me</Button>,
        code: `<div className="transition-colors duration-(--duration-fast) ease-(--ease-standard)" />
<div className="animate-pulse [animation-duration:var(--duration-loop)]" />

/* In CSS */
transition: background var(--duration-fast) var(--ease-standard);`,
      },
    ],
  },
  {
    slug: 'breakpoints',
    title: 'Breakpoints',
    // ds-allow: the docs name the removed Tailwind breakpoints as text; no class is set here
    description: <>The console changes its layout at four widths. Wall screens add a fifth for their large type. Tailwind's default breakpoints (sm, md, lg, xl, 2xl) are removed. Use these tokens, not a width in px: <code>max-compact:</code>, not <code>max-[1000px]:</code>.</>,
    sections: [
      {
        body: (
          <Table head={['Token', 'Width', 'Below this width']} rows={[
            ['--breakpoint-narrow', '45rem · 720px', 'One column. Secondary header items hide.'],
            ['--breakpoint-compact', '62.5rem · 1000px', 'Touch layout. Dialogs take their natural height.'],
            ['--breakpoint-mid', '68.75rem · 1100px', 'Two columns. A side panel goes below the main column.'],
            ['--breakpoint-full', '75rem · 1200px', 'The side columns hide and the header wraps.'],
            ['--breakpoint-wall', '100rem · 1600px', 'Wall screens (the crisis room) use the console type sizes. From here they use their large type for a 1920 × 1080 video wall.'],
          ].map(([t, v, u]) => [<code>{t}</code>, <span className="text-muted-foreground">{v}</span>, u])} />
        ),
      },
      {
        title: 'Usage',
        description: <>Tailwind makes a min-width variant (<code className="text-foreground">compact:</code>) and a max-width variant (<code className="text-foreground">max-compact:</code>) from each token. A media query cannot read var(), so CSS uses theme().</>,
        code: `<Kbd className="max-narrow:hidden">⌘K</Kbd>

/* In CSS */
@media (width < theme(--breakpoint-compact)) { … }`,
      },
    ],
  },
  {
    slug: 'icons',
    title: 'Icons',
    description: <>Every icon comes from lucide-react. Default size 16px in buttons, currentColor stroke. <code>src/app/icons.tsx</code> holds only the logo. Do not draw an icon as inline SVG; only the map may draw SVG.</>,
    sections: [
      {
        title: 'Logo and wordmark',
        // ds-allow: the docs name the font of the wordmark; no style is set here
        description: <>Use the Wordmark component on every screen. It pairs a 24 px mark with the name in 24 px Chakra Petch 400.</>,
        preview: <Wordmark />,
        code: `import { Wordmark } from "@/app/icons"

<Wordmark />`,
      },
      {
        title: 'Lucide icons',
        preview: (
          <div className="grid grid-cols-6 gap-6 text-muted-foreground">
            {[AlertTriangleIcon, BellIcon, CheckCircle2Icon, CircleHelpIcon, FlameIcon, GaugeIcon, MapPinIcon, PhoneIcon, SearchIcon, SettingsIcon, UserIcon, ZapIcon].map((I, i) => <I key={i} className="size-5" />)}
          </div>
        ),
        code: `import { GaugeIcon } from "lucide-react"

<Button size="sm"><GaugeIcon data-icon="inline-start" /> Open gauge</Button>`,
      },
    ],
  },
];
