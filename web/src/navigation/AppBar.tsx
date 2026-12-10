import type { ReactNode, Ref } from 'react';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import './app-bar.css';

export type AppBarProps = {
  /** The logo, usually an AppBarLogo. */
  logo?: ReactNode;
  /** Next to the logo, usually a ContextSwitcher. */
  switcher?: ReactNode;
  /** Screen buttons for wide screens, usually ScreenTabs. Hidden at narrower widths. */
  tabs?: ReactNode;
  /** The screen menu for narrower widths, usually ScreenMenu. Hidden on wide screens. */
  menu?: ReactNode;
  /** The search field, usually a SearchButton. */
  search?: ReactNode;
  /** Icon buttons after a divider: notifications, assistant, user menu. */
  actions?: ReactNode;
  /** A status under the bar, usually LiveStatus. Shown only in the floating form. */
  status?: ReactNode;
  /** Float over full-bleed content with a gradient instead of a background. The parent must be positioned. */
  floating?: boolean;
  /** Make the bar inert, for example while a modal layer is open. */
  inert?: boolean;
  className?: string;
  ref?: Ref<HTMLElement>;
};

/**
 * The app bar: logo, context switcher and screen buttons on the left; search, actions and the user on the right.
 * On narrower screens the bar wraps and the screen buttons give way to the menu.
 */
export function AppBar({ logo, switcher, tabs, menu, search, actions, status, floating = false, inert, className, ref }: AppBarProps) {
  return (
    <header ref={ref} className={cn('appbar', floating && 'appbar-float', className)} inert={inert}>
      <div className="appbar-l">
        <div className="flex items-center gap-5.5">
          {logo}
          {switcher}
        </div>
        {tabs}
      </div>
      <div className="appbar-r">
        {menu && <div className="appbar-menu">{menu}</div>}
        {search}
        {search && actions && <Separator orientation="vertical" className="h-6 data-vertical:self-center" />}
        {actions}
      </div>
      {floating && status && <div className="appbar-status">{status}</div>}
    </header>
  );
}
