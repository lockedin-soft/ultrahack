import { useState, type ComponentType } from 'react';
import { ChevronDownIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { space } from '@/lib/layout';
import { cn } from '@/lib/utils';
import { Tip } from './Tip';

/** Gap between the switcher and its menu. */
const SWITCHER_OFFSET = space(1.5);

export type ContextOption = {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>;
};

export type ContextSwitcherProps = {
  /** The fixed first item, for example the live view. */
  primary: ContextOption;
  /** An optional fixed second item, after a divider. */
  secondary?: ContextOption;
  /** Items after the fixed ones, each with an icon and a title. */
  items?: ContextOption[];
  /** The id of the selected option. An unknown id shows the first item. */
  value: string;
  onSelect: (id: string) => void;
  /** Accessible name of the menu. */
  menuLabel: string;
  /** Control the menu from outside. Leave out to let the switcher keep its own state. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

/** A dropdown that switches what the app shows. The button shows the selected item; its chevron turns while the menu is open. */
export function ContextSwitcher({ primary, secondary, items = [], value, onSelect, menuLabel, open: openProp, onOpenChange }: ContextSwitcherProps) {
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOpenState(next);
    onOpenChange?.(next);
  };
  const selected = [primary, ...(secondary ? [secondary] : []), ...items].find(({ id }) => id === value) ?? primary;
  const Icon = selected.icon;
  const PrimaryIcon = primary.icon;
  const SecondaryIcon = secondary?.icon;

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <Tip label={selected.label}>
        <DropdownMenuTrigger asChild>
          <Button variant="strip" size="lg" className="w-52 gap-2.5 max-narrow:w-36">
            <Icon aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-left">{selected.label}</span>
            <ChevronDownIcon className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
          </Button>
        </DropdownMenuTrigger>
      </Tip>
      {/* Esc closes the menu only, not the next layer under it. */}
      <DropdownMenuContent align="start" sideOffset={SWITCHER_OFFSET} aria-label={menuLabel}
        className="max-w-[calc(100vw-(--spacing(8)))]" onEscapeKeyDown={(e) => e.stopPropagation()}>
        <DropdownMenuItem onSelect={() => onSelect(primary.id)}>
          <PrimaryIcon aria-hidden="true" /> {primary.label}
        </DropdownMenuItem>
        {(secondary || items.length > 0) && <DropdownMenuSeparator />}
        {secondary && SecondaryIcon && (
          <DropdownMenuItem onSelect={() => onSelect(secondary.id)}>
            <SecondaryIcon aria-hidden="true" /> {secondary.label}
          </DropdownMenuItem>
        )}
        {items.map(({ id, label, icon: ItemIcon }) => (
          <DropdownMenuItem key={id} onSelect={() => onSelect(id)}>
            <ItemIcon aria-hidden="true" /><span className="min-w-0 whitespace-normal">{label}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
