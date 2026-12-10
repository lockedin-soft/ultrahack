import { Fragment, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { space } from '@/lib/layout';

/** Gap between the avatar and its menu. */
const USER_MENU_OFFSET = space(2);

export type UserMenuItem = {
  id: string;
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  /** Keep the menu open after the item runs, for example while it waits for a result. */
  keepOpen?: boolean;
  /** Draw a divider above the item. */
  separatorBefore?: boolean;
};

export type UserMenuProps = {
  /** The user's name. */
  name: string;
  /** Initials on the avatar. Taken from the name when left out. */
  initials?: string;
  items: UserMenuItem[];
  /** Accessible name of the avatar button, for example "Open the user menu". It follows the user's name. */
  triggerLabel: string;
  /** Accessible name of the menu. */
  menuLabel: string;
  /** A message shown at the end of the menu, for example when an action failed. */
  error?: string;
  /** Content above the items, for example a choice of who the user acts as. */
  header?: ReactNode;
};

/** Initials from a name or an email address: the first letters of the first and last word, or the first two letters of one word. */
export function initialsOf(name: string) {
  const words = (name.includes('@') ? name.split('@')[0].split(/[._-]+/) : name.split(/\s+/)).filter((w) => /^\p{L}/u.test(w));
  return (words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase();
}

/** An avatar button with the user's initials and a menu of actions. */
export function UserMenu({ name, initials, items, triggerLabel, menuLabel, error, header }: UserMenuProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative flex flex-none items-center">
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <Button variant="default" size="icon-lg" className="border-line-strong text-xs hover:border-muted-foreground aria-expanded:bg-primary-hover"
            aria-label={`${name}. ${triggerLabel}`}>
            {initials ?? initialsOf(name)}
          </Button>
        </DropdownMenuTrigger>
        {/* Esc closes the menu only, not the next layer under it. */}
        <DropdownMenuContent align="end" sideOffset={USER_MENU_OFFSET} aria-label={menuLabel} onEscapeKeyDown={(e) => e.stopPropagation()}
          className="w-60 py-1.5 shadow-menu">
          {header}
          {items.map((item) => (
            <Fragment key={item.id}>
              {item.separatorBefore && <DropdownMenuSeparator />}
              <DropdownMenuItem disabled={item.disabled} onSelect={(e) => {
                if (item.keepOpen) e.preventDefault();
                item.onSelect();
              }}>{item.label}</DropdownMenuItem>
            </Fragment>
          ))}
          {error && <div role="alert" className="px-3 py-1 font-sans text-xs text-op-out-foreground">{error}</div>}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
