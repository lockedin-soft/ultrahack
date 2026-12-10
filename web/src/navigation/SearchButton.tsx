import { useEffect, useRef } from 'react';
import { SearchIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';

export type SearchButtonProps = {
  /** The text inside the field. */
  placeholder: string;
  /** Accessible name, which can say what search finds. */
  label: string;
  /** Called on click and on ⌘K / Ctrl+K. */
  onOpen?: () => void;
  disabled?: boolean;
  /** Listen for ⌘K / Ctrl+K and show the hint. On by default. */
  shortcut?: boolean;
};

/** A button that looks like a search field and opens search. ⌘K / Ctrl+K opens it from anywhere. */
export function SearchButton({ placeholder, label, onOpen, disabled = false, shortcut = true }: SearchButtonProps) {
  const open = useRef(onOpen);
  useEffect(() => { open.current = onOpen; });
  useEffect(() => {
    if (!shortcut || disabled || !onOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open.current?.(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shortcut, disabled, onOpen]);

  return (
    <Button variant="field" size="lg" className="appbar-search min-w-9 shrink gap-2.5" onClick={onOpen} disabled={disabled} aria-label={label}>
      <SearchIcon />
      <span className="min-w-0 flex-1 truncate text-left">{placeholder}</span>
      {shortcut && !disabled && <Kbd className="max-narrow:hidden">⌘K</Kbd>}
    </Button>
  );
}
