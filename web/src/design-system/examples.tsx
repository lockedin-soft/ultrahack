import { useState } from 'react';
import {
  AlertTriangleIcon, SendIcon, CheckCircle2Icon, CircleHelpIcon, BoldIcon, ChevronRightIcon, GaugeIcon, InboxIcon, InfoIcon, ItalicIcon,
  MoreHorizontalIcon, PhoneIcon, PlusIcon, SearchIcon, SettingsIcon, TrashIcon, UnderlineIcon, UserIcon,
} from 'lucide-react';
import type { DocEntry } from './DesignSystem';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Bubble, BubbleContent, BubbleGroup } from '@/components/ui/bubble';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Pressable } from '@/components/ui/pressable';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut } from '@/components/ui/command';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
  DropdownMenuShortcut, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput, InputGroupText } from '@/components/ui/input-group';
import { Input } from '@/components/ui/input';
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemQuote, ItemTitle } from '@/components/ui/item';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { Message, MessageAvatar, MessageContent, MessageGroup, MessageHeader } from '@/components/ui/message';
import { MessageScroller, MessageScrollerButton, MessageScrollerProvider, MessageScrollerContent, MessageScrollerItem, MessageScrollerViewport } from '@/components/ui/message-scroller';
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Slider } from '@/components/ui/slider';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Toggle } from '@/components/ui/toggle';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

const imp = (from: string, names: string) => `import { ${names} } from "@/components/ui/${from}"\n\n`;

function SliderDemo() {
  const [v, setV] = useState([40]);
  return (
    <div className="w-64 space-y-3">
      <div className="flex justify-between text-sm"><span>Valve opening</span><span className="t text-muted-foreground">{v[0]}%</span></div>
      <Slider value={v} onValueChange={setV} max={100} step={1}
        thumbProps={{ 'aria-label': 'Valve opening', 'aria-valuetext': `${v[0]} percent` }} />
    </div>
  );
}

export const examples: DocEntry[] = [
  {
    slug: 'accordion',
    title: 'Accordion',
    description: 'A vertically stacked set of headings that each reveal a section of content.',
    sections: [{
      preview: (
        <Accordion type="single" collapsible className="w-full max-w-md">
          <AccordionItem value="a"><AccordionTrigger>What does degraded mean?</AccordionTrigger><AccordionContent>The asset works, but below its rated capacity.</AccordionContent></AccordionItem>
          <AccordionItem value="b"><AccordionTrigger>Who gets notified?</AccordionTrigger><AccordionContent>The shift lead and the asset owner.</AccordionContent></AccordionItem>
          <AccordionItem value="c"><AccordionTrigger>Where does the data come from?</AccordionTrigger><AccordionContent>Gauges, field reports and phone calls.</AccordionContent></AccordionItem>
        </Accordion>
      ),
      code: imp('accordion', 'Accordion, AccordionContent, AccordionItem, AccordionTrigger') + `<Accordion type="single" collapsible>
  <AccordionItem value="a">
    <AccordionTrigger>What does degraded mean?</AccordionTrigger>
    <AccordionContent>The asset works, but below its rated capacity.</AccordionContent>
  </AccordionItem>
</Accordion>`,
    }],
  },
  {
    slug: 'alert',
    title: 'Alert',
    description: 'Displays a callout for user attention.',
    sections: [
      {
        title: 'Default',
        preview: (
          <Alert className="max-w-md"><InfoIcon /><AlertTitle>Replay mode</AlertTitle><AlertDescription>You are looking at data from 14:00. Live updates are paused.</AlertDescription></Alert>
        ),
        code: imp('alert', 'Alert, AlertDescription, AlertTitle') + `<Alert>
  <InfoIcon />
  <AlertTitle>Replay mode</AlertTitle>
  <AlertDescription>You are looking at data from 14:00.</AlertDescription>
</Alert>`,
      },
      {
        title: 'Destructive',
        preview: (
          <Alert variant="destructive" className="max-w-md"><AlertTriangleIcon /><AlertTitle>Gauge offline</AlertTitle><AlertDescription>PT-4102 stopped sending data 3 minutes ago.</AlertDescription></Alert>
        ),
        code: `<Alert variant="destructive">
  <AlertTriangleIcon />
  <AlertTitle>Gauge offline</AlertTitle>
  <AlertDescription>PT-4102 stopped sending data 3 minutes ago.</AlertDescription>
</Alert>`,
      },
      {
        title: 'Status',
        description: 'degraded is an operational warning. normal is a normal or confirmed state. conflict is information quality: sources disagree. It is violet, never an alarm colour.',
        preview: (
          <div className="flex w-full max-w-md flex-col gap-2">
            <Alert variant="degraded"><AlertTriangleIcon /><AlertTitle>Check-in overdue</AlertTitle><AlertDescription>Crew N-3 did not check in at 14:40.</AlertDescription></Alert>
            <Alert variant="normal"><CheckCircle2Icon /><AlertTitle>Proposed resolution</AlertTitle><AlertDescription>Keep 38.0 bar from the field report.</AlertDescription></Alert>
            <Alert variant="conflict"><CircleHelpIcon /><AlertTitle>Pressure readings disagree</AlertTitle><AlertDescription>The station gauge and the field report give different values.</AlertDescription></Alert>
          </div>
        ),
        code: `<Alert variant="degraded">…</Alert>
<Alert variant="normal">…</Alert>
<Alert variant="conflict">
  <CircleHelpIcon />
  <AlertTitle>Pressure readings disagree</AlertTitle>
  <AlertDescription>The station gauge and the field report give different values.</AlertDescription>
</Alert>`,
      },
      {
        title: 'Quote',
        description: 'Quoted text, for example an instruction or a reply from a crew. It has no status colour.',
        preview: (
          <Alert variant="quote" className="max-w-md"><AlertTitle>Reply from Bram · 14:36</AlertTitle><AlertDescription>Gauge at the west station reads 38 bar. Handwheel is chained.</AlertDescription></Alert>
        ),
        code: `<Alert variant="quote">
  <AlertTitle>Reply from Bram · 14:36</AlertTitle>
  <AlertDescription>Gauge at the west station reads 38 bar.</AlertDescription>
</Alert>`,
      },
    ],
  },
  {
    slug: 'badge',
    title: 'Badge',
    description: 'Displays a small label or a count.',
    sections: [{
      preview: (
        <>
          <Badge>Default</Badge><Badge variant="outline">Outline</Badge>
          <Badge variant="destructive">Destructive</Badge><Badge variant="ghost">Ghost</Badge>
          <Badge variant="outline" className="gap-1.5"><span className="size-1.5 rounded-full bg-op-degraded" />Degraded</Badge>
        </>
      ),
      code: imp('badge', 'Badge') + `<Badge>Default</Badge>
<Badge variant="outline">Outline</Badge>
<Badge variant="destructive">Destructive</Badge>
<Badge variant="outline"><span className="size-1.5 rounded-full bg-op-degraded" />Degraded</Badge>`,
    }, {
      title: 'Status',
      description: 'One variant per operational state. Use shape="square" for the flat console look.',
      preview: (
        <>
          <Badge variant="out">Out of service</Badge><Badge variant="degraded">Degraded</Badge><Badge variant="normal">Normal</Badge>
          <Badge variant="unknown">Unknown</Badge><Badge variant="conflict">Conflict</Badge>
          <Badge variant="count">12</Badge><Badge variant="degraded" shape="square">Square</Badge>
        </>
      ),
      code: `<Badge variant="out">Out of service</Badge>
<Badge variant="degraded">Degraded</Badge>
<Badge variant="normal">Normal</Badge>
<Badge variant="unknown">Unknown</Badge>
<Badge variant="conflict">Conflict</Badge>
<Badge variant="count">12</Badge>
<Badge variant="degraded" shape="square">Square</Badge>`,
    }, {
      title: 'Counts and markers',
      description: 'Use notification for a count on a control. Use alert for an alarm count. Use marker for a quiet label.',
      preview: (
        <>
          <Badge variant="notification" size="sm">3</Badge>
          <Badge variant="alert" size="sm">1</Badge>
          <Badge variant="marker"><span className="size-2 rounded-full border border-current" />AI proposed</Badge>
          <Badge variant="count" size="sm">4</Badge>
        </>
      ),
      code: `<Badge variant="notification" size="sm">3</Badge>
<Badge variant="alert" size="sm">1</Badge>
<Badge variant="marker"><span className="size-2 rounded-full border border-current" />AI proposed</Badge>
<Badge variant="count" size="sm">4</Badge>`,
    }, {
      title: 'Strong weight',
      description: 'weight="strong" makes the text semibold. Use it for a short tag that must stand out in a dense row, for example "AI suggests".',
      preview: (
        <>
          <Badge variant="normal" shape="square" weight="strong">AI suggests</Badge>
          <Badge variant="conflict" shape="square" weight="strong">Disputed</Badge>
          <Badge variant="outline" shape="square" size="sm" weight="strong">2</Badge>
        </>
      ),
      code: `<Badge variant="normal" shape="square" weight="strong">AI suggests</Badge>
<Badge variant="outline" shape="square" size="sm" weight="strong">2</Badge>`,
    }, {
      title: 'Conflict count and plain',
      description: 'conflict-count is the number of open conflicts. It is violet, because a conflict is not an alarm. plain is a neutral status as text, with no box and no colour.',
      preview: (
        <>
          <Badge variant="conflict-count">2</Badge>
          <Badge variant="plain" shape="square">Not decided</Badge>
        </>
      ),
      code: `<Badge variant="conflict-count">2</Badge>
<Badge variant="plain" shape="square">Not decided</Badge>`,
    }, {
      title: 'Tag, md and lg sizes',
      description: 'size="tag" is a small status tag in a row or a claim header. size="md" and size="lg" show the incident level (L1 to L3): md in lists, lg in the header.',
      preview: (
        <>
          <Badge variant="degraded" shape="square" size="tag">Unconfirmed</Badge>
          <Badge variant="outline" shape="square" size="md" weight="strong">L2</Badge>
          <Badge variant="outline" shape="square" size="lg" weight="strong">L2</Badge>
        </>
      ),
      code: `<Badge variant="degraded" shape="square" size="tag">Unconfirmed</Badge>
<Badge variant="outline" shape="square" size="md" weight="strong">L2</Badge>
<Badge variant="outline" shape="square" size="lg" weight="strong">L2</Badge>`,
    }],
  },
  {
    slug: 'bubble',
    title: 'Bubble',
    description: 'A chat bubble for one message. Use it inside Message for conversations with Ask AI.',
    sections: [{
      preview: (
        <BubbleGroup className="w-full max-w-md">
          <Bubble><BubbleContent>Why is FAX-101 degraded?</BubbleContent></Bubble>
          <Bubble align="end" variant="secondary"><BubbleContent>Pressure dropped to 9.8 bar at 14:31.</BubbleContent></Bubble>
          <Bubble variant="outline"><BubbleContent>Outline</BubbleContent></Bubble>
          <Bubble variant="muted"><BubbleContent>Muted</BubbleContent></Bubble>
          <Bubble variant="ghost"><BubbleContent>Ghost: no fill and no padding, for a long answer at full width</BubbleContent></Bubble>
        </BubbleGroup>
      ),
      code: imp('bubble', 'Bubble, BubbleContent, BubbleGroup') + `<BubbleGroup>
  <Bubble><BubbleContent>Why is FAX-101 degraded?</BubbleContent></Bubble>
  <Bubble align="end" variant="secondary">
    <BubbleContent>Pressure dropped to 9.8 bar at 14:31.</BubbleContent>
  </Bubble>
  <Bubble variant="ghost"><BubbleContent>A long answer at full width</BubbleContent></Bubble>
</BubbleGroup>`,
    }],
  },
  {
    slug: 'button',
    title: 'Button',
    description: 'Displays a button or a component that looks like a button.',
    sections: [
      {
        title: 'Variants',
        preview: (
          <>
            <Button>Default</Button><Button variant="secondary">Secondary</Button><Button variant="outline">Outline</Button>
            <Button variant="ghost">Ghost</Button><Button variant="destructive">Destructive</Button><Button variant="link">Link</Button>
          </>
        ),
        code: imp('button', 'Button') + `<Button>Default</Button>
<Button variant="secondary">Secondary</Button>
<Button variant="outline">Outline</Button>
<Button variant="ghost">Ghost</Button>
<Button variant="destructive">Destructive</Button>
<Button variant="link">Link</Button>`,
      },
      {
        title: 'Inline link',
        description: 'variant="inline-link" puts a link-style button inside running text. It has no height or padding and takes the font size of the text around it. The focus ring stays.',
        preview: <p className="text-sm text-muted-foreground">The crew did not reply. <Button variant="inline-link">Call again</Button> or pick another crew.</p>,
        code: `<p>The crew did not reply. <Button variant="inline-link">Call again</Button> or pick another crew.</p>`,
      },
      {
        title: 'Warning',
        // ds-allow: the docs tell the reader not to use this colour for a conflict
        description: 'An action on equipment in a degraded state, for example "Call crew". It uses the --op-degraded fill. Do not use it for a conflict: a conflict is not an alarm.',
        preview: <><Button variant="warning"><PhoneIcon data-icon="inline-start" />Call crew N-3</Button><Button variant="warning" size="sm">Acknowledge</Button></>,
        code: `<Button variant="warning"><PhoneIcon data-icon="inline-start" />Call crew N-3</Button>
<Button variant="warning" size="sm">Acknowledge</Button>`,
      },
      {
        title: 'Sizes',
        preview: <><Button size="xs">Extra small</Button><Button size="sm">Small</Button><Button>Default</Button><Button size="lg">Large</Button><Button size="xl">Extra large</Button></>,
        code: `<Button size="xs">Extra small</Button>
<Button size="sm">Small</Button>
<Button>Default</Button>
<Button size="lg">Large</Button>
<Button size="xl">Extra large</Button>`,
      },
      {
        title: 'With icon',
        preview: (
          <>
            <Button variant="outline"><PhoneIcon data-icon="inline-start" />Call owner</Button>
            <Button variant="secondary">Next<ChevronRightIcon data-icon="inline-end" /></Button>
            <Button variant="outline" size="icon-xs" aria-label="Add"><PlusIcon /></Button>
            <Button variant="outline" size="icon-sm" aria-label="Settings"><SettingsIcon /></Button>
            <Button variant="outline" size="icon" aria-label="Search"><SearchIcon /></Button>
            <Button variant="outline" size="icon-lg" aria-label="Delete"><TrashIcon /></Button>
          </>
        ),
        code: `<Button variant="outline"><PhoneIcon data-icon="inline-start" />Call owner</Button>
<Button variant="outline" size="icon-sm" aria-label="Settings"><SettingsIcon /></Button>`,
      },
      {
        title: 'Strip, field and rail',
        description: 'strip is a filled control in a header bar, for example the incident switcher. field looks like a search field and opens search; its text is the placeholder. rail is icon-only navigation in the left rail: use size="icon-xl" (a 40px target with a 20px icon) and aria-pressed or aria-current to fill the current item.',
        preview: (
          <>
            <Button variant="strip" size="sm">INC-2041<ChevronRightIcon data-icon="inline-end" /></Button>
            <Button variant="field" className="w-56"><SearchIcon data-icon="inline-start" />Search assets, people…</Button>
            <Button variant="rail" size="icon-xl" aria-label="Alerts" aria-pressed><InboxIcon /></Button>
            <Button variant="rail" size="icon-xl" aria-label="Settings"><SettingsIcon /></Button>
          </>
        ),
        code: `<Button variant="strip" size="sm">INC-2041<ChevronRightIcon data-icon="inline-end" /></Button>
<Button variant="field"><SearchIcon data-icon="inline-start" />Search assets, people…</Button>
<Button variant="rail" size="icon-xl" aria-label="Alerts" aria-pressed={open}><InboxIcon /></Button>`,
      },
      {
        title: 'Disabled',
        preview: <><Button disabled>Default</Button><Button variant="outline" disabled>Outline</Button></>,
        code: `<Button disabled>Default</Button>`,
      },
    ],
  },
  {
    slug: 'card',
    title: 'Card',
    description: 'A container with a header, content and footer.',
    sections: [{
      preview: (
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>FAX-101 compressor</CardTitle>
            <CardDescription>Train A · Boil-off gas</CardDescription>
            <CardAction><Badge variant="outline" className="gap-1.5"><span className="size-1.5 rounded-full bg-op-degraded" />Degraded</Badge></CardAction>
          </CardHeader>
          <CardContent><div className="t text-display">9.8 <span className="text-base text-muted-foreground">bar</span></div></CardContent>
          <CardFooter className="gap-2"><Button size="sm">Open asset</Button><Button size="sm" variant="ghost">Dismiss</Button></CardFooter>
        </Card>
      ),
      code: imp('card', 'Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle') + `<Card>
  <CardHeader>
    <CardTitle>FAX-101 compressor</CardTitle>
    <CardDescription>Train A · Boil-off gas</CardDescription>
    <CardAction><Badge variant="outline">Degraded</Badge></CardAction>
  </CardHeader>
  <CardContent>9.8 bar</CardContent>
  <CardFooter><Button size="sm">Open asset</Button></CardFooter>
</Card>`,
    }],
  },
  {
    slug: 'checkbox',
    title: 'Checkbox',
    description: 'A box the user ticks to pick one or more options.',
    sections: [{
      preview: (
        <div className="flex flex-col gap-3 text-sm">
          {['Shift lead', 'Asset owner', 'Fire service'].map((l, i) => (
            <label key={l} className="flex items-center gap-2.5"><Checkbox defaultChecked={i === 0} />{l}</label>
          ))}
          <label className="flex items-center gap-2.5 text-muted-foreground"><Checkbox disabled />Police (not on call)</label>
        </div>
      ),
      code: imp('checkbox', 'Checkbox') + `<label className="flex items-center gap-2.5">
  <Checkbox defaultChecked />
  Shift lead
</label>`,
    }],
  },
  {
    slug: 'command',
    title: 'Command',
    description: 'A fast, composable command menu with search (cmdk). Use CommandDialog for a ⌘K palette.',
    sections: [{
      preview: (
        <Command className="w-full max-w-md rounded-lg border border-border">
          <CommandInput placeholder="Search assets, people…" />
          <CommandList>
            <CommandEmpty>No results.</CommandEmpty>
            <CommandGroup heading="Assets">
              <CommandItem><GaugeIcon />FAX-101 compressor</CommandItem>
              <CommandItem><GaugeIcon />PT-4102 pressure gauge</CommandItem>
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup heading="People">
              <CommandItem><UserIcon />Shift lead<CommandShortcut>⌘L</CommandShortcut></CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      ),
      code: imp('command', 'Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList') + `<Command>
  <CommandInput placeholder="Search assets, people…" />
  <CommandList>
    <CommandEmpty>No results.</CommandEmpty>
    <CommandGroup heading="Assets">
      <CommandItem><GaugeIcon />FAX-101 compressor</CommandItem>
    </CommandGroup>
  </CommandList>
</Command>`,
    }],
  },
  {
    slug: 'dialog',
    title: 'Dialog',
    description: 'A window overlaid on the page. The content behind it is inert.',
    sections: [
      {
        title: 'Fullscreen',
        description: 'A window-filling surface for a shared display. Browser fullscreen is managed by the caller.',
        preview: <Dialog>
          <DialogTrigger asChild><Button variant="outline">Open fullscreen dialog</Button></DialogTrigger>
          <DialogContent variant="fullscreen" showCloseButton={false} aria-describedby={undefined}>
            <DialogHeader className="flex-row items-center justify-between p-4">
              <DialogTitle>Fullscreen dialog</DialogTitle>
              <DialogClose asChild><Button variant="outline">Exit</Button></DialogClose>
            </DialogHeader>
          </DialogContent>
        </Dialog>,
        code: '<DialogContent variant="fullscreen" showCloseButton={false}>…</DialogContent>',
      },{
      preview: (
        <Dialog>
          <DialogTrigger asChild><Button variant="outline">Open dialog</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>Close incident?</DialogTitle><DialogDescription>The incident moves to history. You can open it again later.</DialogDescription></DialogHeader>
            <DialogFooter><DialogClose asChild><Button variant="ghost">Cancel</Button></DialogClose><DialogClose asChild><Button>Close incident</Button></DialogClose></DialogFooter>
          </DialogContent>
        </Dialog>
      ),
      code: imp('dialog', 'Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger') + `<Dialog>
  <DialogTrigger asChild><Button variant="outline">Open dialog</Button></DialogTrigger>
  <DialogContent>
    <DialogHeader>
      <DialogTitle>Close incident?</DialogTitle>
      <DialogDescription>The incident moves to history.</DialogDescription>
    </DialogHeader>
    <DialogFooter>
      <DialogClose asChild><Button variant="ghost">Cancel</Button></DialogClose>
      <Button>Close incident</Button>
    </DialogFooter>
  </DialogContent>
</Dialog>`,
    }, {
      title: 'Bare',
      description: 'variant="bare" removes the frame: no radius, fill, padding, ring or shadow. The width fits the content. Use it when the content draws its own surface, for example a photo or a command palette. Give it a DialogTitle for screen readers.',
      preview: (
        <Dialog>
          <DialogTrigger asChild><Button variant="outline">Open bare dialog</Button></DialogTrigger>
          <DialogContent variant="bare" showCloseButton={false}>
            <DialogTitle className="sr-only">Photo</DialogTitle>
            <div className="tile rounded-lg p-6 text-sm">The content draws its own surface.</div>
          </DialogContent>
        </Dialog>
      ),
      code: `<DialogContent variant="bare" showCloseButton={false}>
  <DialogTitle className="sr-only">Photo</DialogTitle>
  <img src={photo} alt="" className="rounded-lg" />
</DialogContent>`,
    }],
  },
  {
    slug: 'dropdown-menu',
    title: 'Dropdown Menu',
    description: 'A menu of actions that opens from a button.',
    sections: [{
      preview: (
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="More actions"><MoreHorizontalIcon /></Button></DropdownMenuTrigger>
          <DropdownMenuContent className="w-48">
            <DropdownMenuLabel>Incident</DropdownMenuLabel>
            <DropdownMenuGroup>
              <DropdownMenuItem>Notify<DropdownMenuShortcut>⌘N</DropdownMenuShortcut></DropdownMenuItem>
              <DropdownMenuItem>New action</DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive"><TrashIcon />Close incident</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
      code: imp('dropdown-menu', 'DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger') + `<DropdownMenu>
  <DropdownMenuTrigger asChild>
    <Button variant="outline" size="icon" aria-label="More actions"><MoreHorizontalIcon /></Button>
  </DropdownMenuTrigger>
  <DropdownMenuContent>
    <DropdownMenuLabel>Incident</DropdownMenuLabel>
    <DropdownMenuItem>Notify</DropdownMenuItem>
    <DropdownMenuSeparator />
    <DropdownMenuItem variant="destructive">Close incident</DropdownMenuItem>
  </DropdownMenuContent>
</DropdownMenu>`,
    }],
  },
  {
    slug: 'empty',
    title: 'Empty',
    description: 'An empty state with an icon, a title, a description and an action.',
    sections: [{
      preview: (
        <Empty className="w-full max-w-md border border-dashed border-border">
          <EmptyHeader>
            <EmptyMedia variant="icon"><InboxIcon /></EmptyMedia>
            <EmptyTitle>No open incidents</EmptyTitle>
            <EmptyDescription>All assets report normal. New incidents appear here.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent><Button size="sm" variant="outline">Show history</Button></EmptyContent>
        </Empty>
      ),
      code: imp('empty', 'Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle') + `<Empty>
  <EmptyHeader>
    <EmptyMedia variant="icon"><InboxIcon /></EmptyMedia>
    <EmptyTitle>No open incidents</EmptyTitle>
    <EmptyDescription>All assets report normal.</EmptyDescription>
  </EmptyHeader>
  <EmptyContent><Button size="sm" variant="outline">Show history</Button></EmptyContent>
</Empty>`,
    }],
  },
  {
    slug: 'input',
    title: 'Input',
    description: 'A text field.',
    sections: [{
      preview: (
        <div className="grid w-full max-w-sm gap-3">
          <Input placeholder="Asset tag, e.g. PT-4102" aria-label="Asset tag" />
          <Input disabled placeholder="Disabled" aria-label="Disabled" />
          <Input aria-invalid placeholder="Invalid" aria-label="Invalid" />
        </div>
      ),
      code: imp('input', 'Input') + `<Input placeholder="Asset tag, e.g. PT-4102" />
<Input disabled />
<Input aria-invalid />`,
    }],
  },
  {
    slug: 'input-group',
    title: 'Input Group',
    description: 'An input with addons: icons, text or buttons before or after the field.',
    sections: [{
      preview: (
        <div className="grid w-full max-w-sm gap-3">
          <InputGroup>
            <InputGroupAddon><SearchIcon /></InputGroupAddon>
            <InputGroupInput placeholder="Search…" aria-label="Search" />
          </InputGroup>
          <InputGroup>
            <InputGroupInput placeholder="12.4" aria-label="Pressure" />
            <InputGroupAddon align="inline-end"><InputGroupText>bar</InputGroupText></InputGroupAddon>
          </InputGroup>
          <InputGroup size="lg">
            <InputGroupInput placeholder="Ask AI" aria-label="Ask AI" />
            <InputGroupAddon align="inline-end"><InputGroupButton size="icon-sm" aria-label="Send"><SendIcon /></InputGroupButton></InputGroupAddon>
          </InputGroup>
        </div>
      ),
      code: imp('input-group', 'InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput, InputGroupText') + `<InputGroup>
  <InputGroupAddon><SearchIcon /></InputGroupAddon>
  <InputGroupInput placeholder="Search…" />
</InputGroup>

<InputGroup>
  <InputGroupInput placeholder="12.4" />
  <InputGroupAddon align="inline-end"><InputGroupText>bar</InputGroupText></InputGroupAddon>
</InputGroup>

<InputGroup size="lg">
  <InputGroupInput placeholder="Ask AI" />
  <InputGroupAddon align="inline-end"><InputGroupButton size="icon-sm" aria-label="Send"><SendIcon /></InputGroupButton></InputGroupAddon>
</InputGroup>`,
    }],
  },
  {
    slug: 'item',
    title: 'Item',
    description: 'A row with media, a title, a description and actions. Use it for lists of assets, people or events.',
    sections: [{
      preview: (
        <div className="flex w-full max-w-md flex-col gap-2">
          <Item variant="outline">
            <ItemMedia variant="icon"><GaugeIcon /></ItemMedia>
            <ItemContent><ItemTitle>PT-4102</ItemTitle><ItemDescription>Pressure gauge · Train A</ItemDescription></ItemContent>
            <ItemActions><Button size="sm" variant="outline">Open</Button></ItemActions>
          </Item>
          <Item variant="muted">
            <ItemMedia variant="icon"><UserIcon /></ItemMedia>
            <ItemContent><ItemTitle>Shift lead</ItemTitle><ItemDescription>On call until 18:00</ItemDescription></ItemContent>
            <ItemActions><Button size="icon-sm" variant="ghost" aria-label="Call"><PhoneIcon /></Button></ItemActions>
          </Item>
        </div>
      ),
      code: imp('item', 'Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle') + `<Item variant="outline">
  <ItemMedia variant="icon"><GaugeIcon /></ItemMedia>
  <ItemContent>
    <ItemTitle>PT-4102</ItemTitle>
    <ItemDescription>Pressure gauge · Train A</ItemDescription>
  </ItemContent>
  <ItemActions><Button size="sm" variant="outline">Open</Button></ItemActions>
</Item>`,
    }, {
      title: 'Conflict side',
      description: <>One side of a conflict. The line is <code className="text-foreground">--iq-conflict</code> and the focus and selection ring is <code className="text-foreground">--iq-ring</code>. It never uses an --op-* colour. Press Tab to see the ring.</>,
      preview: (
        <div className="flex w-full max-w-md flex-col gap-2">
          <Item variant="conflict" tabIndex={0}>
            <ItemContent><ItemTitle>Station gauge · 41.2 bar</ItemTitle><ItemDescription>Telemetry · 14:31</ItemDescription></ItemContent>
          </Item>
          <Item variant="conflict" data-selected="true">
            <ItemContent>
              <ItemTitle>Field report · 38.0 bar</ItemTitle><ItemDescription>Bram · voice call · 14:36</ItemDescription>
              <ItemQuote>"Gauge at the west station reads 38 bar."</ItemQuote>
            </ItemContent>
            <ItemActions><Badge variant="conflict">Selected</Badge></ItemActions>
          </Item>
        </div>
      ),
      code: `<Item variant="conflict" data-selected={picked === "b"}>
  <ItemContent>
    <ItemTitle>Field report · 38.0 bar</ItemTitle>
    <ItemDescription>Bram · voice call · 14:36</ItemDescription>
    <ItemQuote>"Gauge at the west station reads 38 bar."</ItemQuote>
  </ItemContent>
</Item>`,
    }, {
      title: 'Quote',
      description: <><code className="text-foreground">ItemQuote</code> shows quoted evidence inside an item, for example the words of a field report or a phone reply.</>,
      preview: (
        <Item variant="outline" className="w-full max-w-md">
          <ItemContent><ItemTitle>Phone reply · crew N-3</ItemTitle><ItemQuote>{'On site at P-West.\nValve BV-04 is closed.'}</ItemQuote></ItemContent>
        </Item>
      ),
      code: imp('item', 'Item, ItemContent, ItemQuote, ItemTitle') + `<Item variant="outline">
  <ItemContent>
    <ItemTitle>Phone reply · crew N-3</ItemTitle>
    <ItemQuote>On site at P-West. Valve BV-04 is closed.</ItemQuote>
  </ItemContent>
</Item>`,
    }, {
      title: 'Option',
      description: 'variant="option" is a selectable row for a RadioGroupItem or a Checkbox. Render it as a <label> with asChild. Column 1 holds the control, column 2 the text. The checked control marks the row.',
      preview: (
        <RadioGroup defaultValue="call" className="w-full max-w-md gap-2">
          {[['call', 'Call crew N-3', 'Voice call to the crew lead'], ['sms', 'Send a text', 'The crew confirms by reply']].map(([v, t, d]) => (
            <Item key={v} variant="option" asChild>
              <label><RadioGroupItem value={v} className="mt-0.5" /><span><span className="block font-medium">{t}</span><span className="block text-xs text-muted-foreground">{d}</span></span></label>
            </Item>
          ))}
        </RadioGroup>
      ),
      code: `<RadioGroup defaultValue="call">
  <Item variant="option" asChild>
    <label>
      <RadioGroupItem value="call" />
      <span>Call crew N-3</span>
    </label>
  </Item>
</RadioGroup>`,
    }, {
      title: 'Sizes',
      description: 'size="xs" is a dense row, for example one source in a list of evidence. Inside a DropdownMenu it has no padding of its own.',
      preview: (
        <div className="flex w-full max-w-md flex-col gap-2">
          <Item variant="outline"><ItemContent><ItemTitle>Default</ItemTitle><ItemDescription>Station gauge · 41.2 bar</ItemDescription></ItemContent></Item>
          <Item variant="outline" size="xs"><ItemContent><ItemTitle>Extra small</ItemTitle><ItemDescription>Field report · 38.0 bar</ItemDescription></ItemContent></Item>
        </div>
      ),
      code: `<Item variant="outline" size="xs">
  <ItemContent>
    <ItemTitle>Field report · 38.0 bar</ItemTitle>
  </ItemContent>
</Item>`,
    }],
  },
  {
    slug: 'kbd',
    title: 'Kbd',
    description: 'Shows a keyboard key or a shortcut.',
    sections: [{
      preview: <><Kbd>Esc</Kbd><KbdGroup><Kbd>⌘</Kbd><Kbd>K</Kbd></KbdGroup><KbdGroup><Kbd>Shift</Kbd><Kbd>N</Kbd></KbdGroup></>,
      code: imp('kbd', 'Kbd, KbdGroup') + `<Kbd>Esc</Kbd>
<KbdGroup><Kbd>⌘</Kbd><Kbd>K</Kbd></KbdGroup>`,
    }],
  },
  {
    slug: 'message',
    title: 'Message',
    description: 'One turn in a conversation: an avatar, a header and the content.',
    sections: [{
      preview: (
        <MessageGroup className="w-full max-w-md">
          <Message>
            <MessageAvatar><UserIcon className="size-4" /></MessageAvatar>
            <MessageContent><MessageHeader>Operator · 14:32</MessageHeader><Bubble variant="secondary"><BubbleContent>Is the FAX-101 trip confirmed?</BubbleContent></Bubble></MessageContent>
          </Message>
          <Message align="end">
            <MessageContent><MessageHeader>AI · 14:32</MessageHeader><Bubble align="end"><BubbleContent>Two sources agree. One phone report conflicts.</BubbleContent></Bubble></MessageContent>
          </Message>
        </MessageGroup>
      ),
      code: imp('message', 'Message, MessageAvatar, MessageContent, MessageGroup, MessageHeader') + `<MessageGroup>
  <Message>
    <MessageAvatar><UserIcon /></MessageAvatar>
    <MessageContent>
      <MessageHeader>Operator · 14:32</MessageHeader>
      <Bubble variant="secondary"><BubbleContent>Is the FAX-101 trip confirmed?</BubbleContent></Bubble>
    </MessageContent>
  </Message>
</MessageGroup>`,
    }],
  },
  {
    slug: 'message-scroller',
    title: 'Message Scroller',
    description: 'A scroll container for a conversation. It sticks to the newest message and shows a jump button.',
    sections: [{
      preview: (
        <div className="h-64 w-full max-w-md rounded-lg border border-border">
          <MessageScrollerProvider>
          <MessageScroller>
            <MessageScrollerViewport className="p-4">
              <MessageScrollerContent className="gap-3">
                {Array.from({ length: 12 }, (_, i) => (
                  <MessageScrollerItem key={i}>
                    <Bubble align={i % 2 ? 'end' : 'start'} variant={i % 2 ? 'default' : 'secondary'}><BubbleContent>Message {i + 1}</BubbleContent></Bubble>
                  </MessageScrollerItem>
                ))}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
          </MessageScroller>
          </MessageScrollerProvider>
        </div>
      ),
      code: imp('message-scroller', 'MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem, MessageScrollerProvider, MessageScrollerViewport') + `<MessageScrollerProvider>
  <MessageScroller>
    <MessageScrollerViewport>
      <MessageScrollerContent>
        {messages.map((m) => <MessageScrollerItem key={m.id}>…</MessageScrollerItem>)}
      </MessageScrollerContent>
    </MessageScrollerViewport>
    <MessageScrollerButton />
  </MessageScroller>
</MessageScrollerProvider>`,
    }],
  },
  {
    slug: 'popover',
    title: 'Popover',
    description: 'Rich content in a floating panel, opened by a button.',
    sections: [{
      preview: (
        <Popover>
          <PopoverTrigger asChild><Button variant="outline">Source details</Button></PopoverTrigger>
          <PopoverContent>
            <PopoverHeader><PopoverTitle>PT-4102</PopoverTitle><PopoverDescription>Last reading 14:38:12 · 9.8 bar</PopoverDescription></PopoverHeader>
          </PopoverContent>
        </Popover>
      ),
      code: imp('popover', 'Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger') + `<Popover>
  <PopoverTrigger asChild><Button variant="outline">Source details</Button></PopoverTrigger>
  <PopoverContent>
    <PopoverHeader>
      <PopoverTitle>PT-4102</PopoverTitle>
      <PopoverDescription>Last reading 14:38:12 · 9.8 bar</PopoverDescription>
    </PopoverHeader>
  </PopoverContent>
</Popover>`,
    }, {
      title: 'Card',
      description: 'variant="card" is a details card that floats over the map, beside a marker.',
      preview: (
        <Popover>
          <PopoverTrigger asChild><Button variant="outline">Marker details</Button></PopoverTrigger>
          <PopoverContent variant="card">
            <PopoverHeader><PopoverTitle>FAX-101 · Train A</PopoverTitle><PopoverDescription>Degraded since 14:31 · 9.8 bar</PopoverDescription></PopoverHeader>
          </PopoverContent>
        </Popover>
      ),
      code: `<PopoverContent variant="card">
  <PopoverHeader>
    <PopoverTitle>FAX-101 · Train A</PopoverTitle>
    <PopoverDescription>Degraded since 14:31 · 9.8 bar</PopoverDescription>
  </PopoverHeader>
</PopoverContent>`,
    }, {
      title: 'List',
      description: 'variant="list" holds a list of full-width rows with no side padding. The list scrolls when it is long.',
      preview: (
        <Popover>
          <PopoverTrigger asChild><Button variant="outline">Assets here (3)</Button></PopoverTrigger>
          <PopoverContent variant="list">
            {['FAX-101', 'PT-4102', 'BV-04'].map((t) => <Item key={t} size="xs"><ItemContent><ItemTitle>{t}</ItemTitle></ItemContent></Item>)}
          </PopoverContent>
        </Popover>
      ),
      code: `<PopoverContent variant="list">
  {assets.map((a) => <Item key={a.id} size="xs">…</Item>)}
</PopoverContent>`,
    }],
  },
  {
    slug: 'pressable',
    title: 'Pressable',
    description: 'A clickable surface with no look of its own, for list rows, timeline rows, map pins and diagram nodes. It gives the DS reset, focus ring, disabled state and cursor. Use Button for anything that should look like a button.',
    sections: [{
      preview: (
        <ul className="w-full max-w-md divide-y divide-border rounded-lg border border-border">
          {[['14:31', 'Pressure drop on P1', 'PT-4102'], ['14:30', 'Gas smell at km 42', 'Crew N-1'], ['14:26', 'Press draft says no gas leaked', 'Comms room']].map(([t, x, src], i) => (
            <li key={t}>
              <Pressable aria-current={i === 0 || undefined} className="grid w-full grid-cols-[--spacing(12)_1fr_auto] items-baseline gap-3 px-3.5 py-2.5 hover:bg-strip aria-[current]:bg-muted">
                <span className="t text-ui text-muted-foreground">{t}</span>
                <span className="text-sm font-semibold">{x}</span>
                <span className="text-xs text-muted-foreground">{src}</span>
              </Pressable>
            </li>
          ))}
        </ul>
      ),
      code: imp('pressable', 'Pressable') + `<Pressable aria-current={selected || undefined} onClick={pick}
  className="grid w-full grid-cols-[--spacing(12)_1fr_auto] gap-3 px-3.5 py-2.5 hover:bg-strip aria-[current]:bg-muted">
  <span className="t text-ui text-muted-foreground">14:31</span>
  <span className="text-sm font-semibold">Pressure drop on P1</span>
</Pressable>`,
    }],
  },
  {
    slug: 'radio-group',
    title: 'Radio Group',
    description: 'A set of options where the user picks exactly one.',
    sections: [{
      preview: (
        <RadioGroup defaultValue="a" className="text-sm">
          {[['a', 'Trust the gauge'], ['b', 'Trust the field report'], ['c', 'Send a crew to check']].map(([v, l]) => (
            <label key={v} className="flex items-center gap-2.5"><RadioGroupItem value={v} />{l}</label>
          ))}
        </RadioGroup>
      ),
      code: imp('radio-group', 'RadioGroup, RadioGroupItem') + `<RadioGroup defaultValue="a">
  <label className="flex items-center gap-2.5"><RadioGroupItem value="a" />Trust the gauge</label>
  <label className="flex items-center gap-2.5"><RadioGroupItem value="b" />Trust the field report</label>
</RadioGroup>`,
    }],
  },
  {
    slug: 'scroll-area',
    title: 'Scroll Area',
    description: 'A scroll container with a styled, thin scrollbar.',
    sections: [{
      title: 'When not to use it',
      description: <>The Radix viewport puts the content in a <code className="text-foreground">display: table</code> box. In that box, a flex row does not shrink, so <code className="text-foreground">truncate</code> and <code className="text-foreground">line-clamp-*</code> do not work. The console lists that truncate or clamp text in flex rows (events, claims, search results) use a native scroll container: <code className="text-foreground">overflow-y-auto</code> on a <code className="text-foreground">min-h-0</code> box. Use ScrollArea only for content that does not truncate.</>,
    }, {
      preview: (
        <ScrollArea className="h-56 w-56 rounded-lg border border-border">
          <div className="p-3">
            <div className="mb-2 text-2xs leading-row-sm font-bold tracking-wide uppercase text-muted-foreground">Events</div>
            {Array.from({ length: 30 }, (_, i) => (
              <div key={i}><div className="py-1.5 t text-sm">14:{String(10 + i).padStart(2, '0')} · EV-{1000 + i}</div><Separator /></div>
            ))}
          </div>
        </ScrollArea>
      ),
      code: imp('scroll-area', 'ScrollArea') + `<ScrollArea className="h-56 w-56 rounded-lg border">
  {events.map((e) => <div key={e.id}>{e.label}</div>)}
</ScrollArea>`,
    }],
  },
  {
    slug: 'select',
    title: 'Select',
    description: 'A list of options to pick one from.',
    sections: [{
      preview: (
        <Select>
          <SelectTrigger className="w-56" aria-label="Train"><SelectValue placeholder="Select a train" /></SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectLabel>Liquefaction</SelectLabel>
              <SelectItem value="a">Train A</SelectItem>
              <SelectItem value="b">Train B</SelectItem>
              <SelectItem value="c" disabled>Train C (offline)</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
      ),
      code: imp('select', 'Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue') + `<Select>
  <SelectTrigger className="w-56"><SelectValue placeholder="Select a train" /></SelectTrigger>
  <SelectContent>
    <SelectGroup>
      <SelectLabel>Liquefaction</SelectLabel>
      <SelectItem value="a">Train A</SelectItem>
      <SelectItem value="b">Train B</SelectItem>
    </SelectGroup>
  </SelectContent>
</Select>`,
    }],
  },
  {
    slug: 'separator',
    title: 'Separator',
    description: 'A thin line that separates content, horizontal or vertical.',
    sections: [{
      preview: (
        <div className="w-full max-w-sm">
          <div className="text-sm font-medium">LNG terminal</div>
          <div className="text-sm text-muted-foreground">Control room console</div>
          <Separator className="my-4" />
          <div className="flex h-5 items-center gap-4 text-sm"><span>Assets</span><Separator orientation="vertical" /><span>People</span><Separator orientation="vertical" /><span>Events</span></div>
        </div>
      ),
      code: imp('separator', 'Separator') + `<Separator className="my-4" />
<Separator orientation="vertical" />`,
    }],
  },
  {
    slug: 'sheet',
    title: 'Sheet',
    description: 'A panel that slides in from an edge of the screen.',
    sections: [{
      preview: (
        <>
          {(['right', 'left', 'bottom'] as const).map((side) => (
            <Sheet key={side}>
              <SheetTrigger asChild><Button variant="outline" className="capitalize">{side}</Button></SheetTrigger>
              <SheetContent side={side}>
                <SheetHeader><SheetTitle>FAX-101</SheetTitle><SheetDescription>Compressor details and recent events.</SheetDescription></SheetHeader>
                <SheetFooter><Button>Open asset</Button></SheetFooter>
              </SheetContent>
            </Sheet>
          ))}
        </>
      ),
      code: imp('sheet', 'Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger') + `<Sheet>
  <SheetTrigger asChild><Button variant="outline">Open</Button></SheetTrigger>
  <SheetContent side="right">
    <SheetHeader>
      <SheetTitle>FAX-101</SheetTitle>
      <SheetDescription>Compressor details and recent events.</SheetDescription>
    </SheetHeader>
  </SheetContent>
</Sheet>`,
    }],
  },
  {
    slug: 'slider',
    title: 'Slider',
    description: 'Picks a value from a range.',
    sections: [{
      title: 'Thumb props',
      description: <>The accessible name goes on the thumb, because the thumb takes the focus. Give it with <code className="text-foreground">thumbProps</code>. Every thumb gets these props.</>,
      preview: <SliderDemo />,
      code: imp('slider', 'Slider') + `const [value, setValue] = useState([40])

<Slider value={value} onValueChange={setValue} max={100} step={1}
  thumbProps={{ "aria-label": "Valve opening", "aria-valuetext": \`\${value[0]} percent\` }} />`,

    }, {
      title: 'Thin track',
      description: <>Use <code className="text-foreground">track="thin"</code> when the line runs under other marks, for example the replay scrubber under its activity bars.</>,
      preview: <div className="w-64"><Slider track="thin" defaultValue={[60]} max={100} step={1} thumbProps={{ 'aria-label': 'Replay time' }} /></div>,
      code: imp('slider', 'Slider') + `<Slider track="thin" defaultValue={[60]} max={100} step={1}
  thumbProps={{ "aria-label": "Replay time" }} />`,
    }],
  },
  {
    slug: 'tabs',
    title: 'Tabs',
    description: 'Layered sections of content. Only one panel shows at a time.',
    sections: [
      {
        title: 'Default',
        preview: (
          <Tabs defaultValue="overview" className="w-full max-w-md">
            <TabsList><TabsTrigger value="overview">Overview</TabsTrigger><TabsTrigger value="events">Events</TabsTrigger><TabsTrigger value="people">People</TabsTrigger></TabsList>
            <TabsContent value="overview" className="text-sm text-muted-foreground">Status and key readings.</TabsContent>
            <TabsContent value="events" className="text-sm text-muted-foreground">Timeline of events.</TabsContent>
            <TabsContent value="people" className="text-sm text-muted-foreground">People on shift.</TabsContent>
          </Tabs>
        ),
        code: imp('tabs', 'Tabs, TabsContent, TabsList, TabsTrigger') + `<Tabs defaultValue="overview">
  <TabsList>
    <TabsTrigger value="overview">Overview</TabsTrigger>
    <TabsTrigger value="events">Events</TabsTrigger>
  </TabsList>
  <TabsContent value="overview">…</TabsContent>
  <TabsContent value="events">…</TabsContent>
</Tabs>`,
      },
      {
        title: 'Line',
        preview: (
          <Tabs defaultValue="a" className="w-full max-w-md">
            <TabsList variant="line"><TabsTrigger value="a">Live</TabsTrigger><TabsTrigger value="b">Replay</TabsTrigger></TabsList>
          </Tabs>
        ),
        code: `<TabsList variant="line">…</TabsList>`,
      },
    ],
  },
  {
    slug: 'textarea',
    title: 'Textarea',
    description: 'A multi-line text field.',
    sections: [{
      preview: <Textarea className="max-w-md" placeholder="Describe what you see on site…" aria-label="Field report" />,
      code: imp('textarea', 'Textarea') + `<Textarea placeholder="Describe what you see on site…" />`,
    }],
  },
  {
    slug: 'toggle',
    title: 'Toggle',
    description: 'A two-state button that is on or off.',
    sections: [{
      preview: (
        <>
          <Toggle aria-label="Bold"><BoldIcon /></Toggle>
          <Toggle variant="outline" aria-label="Italic"><ItalicIcon /></Toggle>
          <Toggle variant="outline" defaultPressed>Only alarms</Toggle>
          <Toggle size="sm" aria-label="Underline"><UnderlineIcon /></Toggle>
        </>
      ),
      code: imp('toggle', 'Toggle') + `<Toggle aria-label="Bold"><BoldIcon /></Toggle>
<Toggle variant="outline" defaultPressed>Only alarms</Toggle>`,
    }],
  },
  {
    slug: 'toggle-group',
    title: 'Toggle Group',
    description: 'A set of toggles. Use type="single" for a segmented control.',
    sections: [{
      preview: (
        <div className="flex flex-col items-center gap-4">
          <ToggleGroup type="single" defaultValue="live" variant="outline" spacing={0}>
            <ToggleGroupItem value="live">Live</ToggleGroupItem><ToggleGroupItem value="1h">1 h</ToggleGroupItem><ToggleGroupItem value="24h">24 h</ToggleGroupItem>
          </ToggleGroup>
          <ToggleGroup type="multiple">
            <ToggleGroupItem value="b" aria-label="Bold"><BoldIcon /></ToggleGroupItem>
            <ToggleGroupItem value="i" aria-label="Italic"><ItalicIcon /></ToggleGroupItem>
            <ToggleGroupItem value="u" aria-label="Underline"><UnderlineIcon /></ToggleGroupItem>
          </ToggleGroup>
        </div>
      ),
      code: imp('toggle-group', 'ToggleGroup, ToggleGroupItem') + `<ToggleGroup type="single" defaultValue="live" variant="outline" spacing={0}>
  <ToggleGroupItem value="live">Live</ToggleGroupItem>
  <ToggleGroupItem value="1h">1 h</ToggleGroupItem>
  <ToggleGroupItem value="24h">24 h</ToggleGroupItem>
</ToggleGroup>`,
    }, {
      title: 'Neutral selection',
      preview: (
        <ToggleGroup type="single" variant="selection" size="sm" spacing={0.5} className="border border-border p-0.5" defaultValue="30" aria-label="Replay speed">
          <ToggleGroupItem value="15">15</ToggleGroupItem>
          <ToggleGroupItem value="30">30</ToggleGroupItem>
          <ToggleGroupItem value="120">120</ToggleGroupItem>
        </ToggleGroup>
      ),
      code: `<ToggleGroup type="single" variant="selection" defaultValue="30" aria-label="Replay speed">
  <ToggleGroupItem value="15">15</ToggleGroupItem>
  <ToggleGroupItem value="30">30</ToggleGroupItem>
</ToggleGroup>`,
    }, {
      title: 'Sizes',
      description: 'size="sm" (28px) fits a toolbar or a panel header. size="xs" (24px) fits a dense row.',
      preview: (
        <div className="flex flex-col items-center gap-4">
          <ToggleGroup type="single" defaultValue="all" variant="outline" size="sm" spacing={0}>
            <ToggleGroupItem value="all">All</ToggleGroupItem><ToggleGroupItem value="open">Open</ToggleGroupItem>
          </ToggleGroup>
          <ToggleGroup type="single" defaultValue="all" variant="outline" size="xs" spacing={0}>
            <ToggleGroupItem value="all">All</ToggleGroupItem><ToggleGroupItem value="open">Open</ToggleGroupItem>
          </ToggleGroup>
        </div>
      ),
      code: `<ToggleGroup type="single" variant="outline" size="sm" spacing={0}>…</ToggleGroup>
<ToggleGroup type="single" variant="outline" size="xs" spacing={0}>…</ToggleGroup>`,
    }],
  },
  {
    slug: 'tooltip',
    title: 'Tooltip',
    description: 'Wrap the app in TooltipProvider. Tooltips show after 500 ms of hover or immediately when the control gets keyboard focus.',
    sections: [{
      preview: (
        <Tooltip>
          <TooltipTrigger asChild><Button variant="outline" size="icon" aria-label="Settings"><SettingsIcon /></Button></TooltipTrigger>
          <TooltipContent>Settings</TooltipContent>
        </Tooltip>
      ),
      code: imp('tooltip', 'Tooltip, TooltipContent, TooltipTrigger') + `<Tooltip>
  <TooltipTrigger asChild>
    <Button variant="outline" size="icon" aria-label="Settings"><SettingsIcon /></Button>
  </TooltipTrigger>
  <TooltipContent>Settings</TooltipContent>
</Tooltip>`,
    }],
  },
];
