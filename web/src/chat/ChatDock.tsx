import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { cn } from '@/lib/utils';
import { ChatPanel, type ChatPanelProps } from './ChatPanel';
import './chat-dock.css';

export function useChatDock() {
  const [open, setOpen] = useState(false);
  const transition = useRef<ViewTransition | null>(null);
  const requestedOpen = useRef(false);

  const changeOpen = useCallback((next: boolean) => {
    if (requestedOpen.current === next) return;
    requestedOpen.current = next;
    transition.current?.skipTransition();
    if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      transition.current = null;
      delete document.documentElement.dataset.chatTransition;
      setOpen(next);
      return;
    }
    const root = document.documentElement;
    root.dataset.chatTransition = '';
    const animation = document.startViewTransition(() => {
      if (transition.current === animation) flushSync(() => setOpen(next));
    });
    transition.current = animation;
    void animation.ready.catch(() => {});
    const cleanup = () => {
      if (transition.current !== animation) return;
      transition.current = null;
      delete root.dataset.chatTransition;
    };
    void animation.finished.then(cleanup, cleanup);
  }, []);

  const toggle = useCallback(() => changeOpen(!requestedOpen.current), [changeOpen]);
  const close = useCallback(() => changeOpen(false), [changeOpen]);
  return { open, toggle, close };
}

type ChatDockProps = Omit<ChatPanelProps, 'panelRef'> & {
  children: ReactNode;
  workspaceClassName?: string;
  triggerRef: RefObject<HTMLButtonElement | null>;
};

export function ChatDock({ children, triggerRef, workspaceClassName, ...panelProps }: ChatDockProps) {
  const { open, onClose } = panelProps;
  const panel = useRef<HTMLElement>(null);
  const [keepDocked, setKeepDocked] = useState(false);
  const restoreFocus = useRef(false);
  const docked = open || keepDocked;

  useLayoutEffect(() => {
    if (open) restoreFocus.current = true;
    if (document.documentElement.hasAttribute('data-chat-transition')) {
      setKeepDocked(false);
      return;
    }
    if (open) {
      setKeepDocked(true);
      return;
    }
    const animations = panel.current?.getAnimations() ?? [];
    if (!animations.length) {
      setKeepDocked(false);
      return;
    }
    let current = true;
    void Promise.allSettled(animations.map(({ finished }) => finished)).then(() => {
      if (current) setKeepDocked(false);
    });
    return () => { current = false; };
  }, [open]);

  useLayoutEffect(() => {
    if (docked || !restoreFocus.current) return;
    restoreFocus.current = false;
    triggerRef.current?.focus({ preventScroll: true });
  }, [docked, triggerRef]);

  useEffect(() => {
    if (!open) return;
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest('[data-radix-popper-content-wrapper], [role="dialog"], [role="menu"], [role="listbox"]')) return;
      event.preventDefault();
      onClose();
    }
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [open, onClose]);

  return (
    <div className="chat-layout group/chat" data-docked={docked || undefined}>
      <div className={cn('chat-workspace', workspaceClassName)}>{children}</div>
      <div className="chat-slot">
        <ChatPanel {...panelProps} panelRef={panel} />
      </div>
    </div>
  );
}
