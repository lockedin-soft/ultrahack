import { MenuIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

export type Screen = { id: string; label: string };

export type ScreenNavProps = {
  screens: Screen[];
  /** The id of the current screen. */
  current: string;
  onSelect: (id: string) => void;
  /** Accessible name of the navigation, for example "Screens". */
  label: string;
};

/** Segmented buttons for the screens, with the current one filled. The app bar hides them at narrower widths. */
export function ScreenTabs({ screens, current, onSelect, label }: ScreenNavProps) {
  return (
    <nav aria-label={label} className="appbar-tabs">
      {screens.map(({ id, label: text }) => (
        <Button key={id} variant={current === id ? 'default' : 'outline'} size="lg" onClick={() => onSelect(id)}
          aria-current={current === id ? 'page' : undefined}>{text}</Button>
      ))}
    </nav>
  );
}

/** The same screens in a menu behind a hamburger button. The app bar shows it at narrower widths. */
export function ScreenMenu({ screens, current, onSelect, label }: ScreenNavProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon-lg" aria-label={label}>
          <MenuIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label={label}>
        <DropdownMenuRadioGroup value={current}>
          {screens.map(({ id, label: text }) => (
            <DropdownMenuRadioItem key={id} value={id} onSelect={() => onSelect(id)}>
              {text}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
