import * as ResizablePrimitive from 'react-resizable-panels';
import { cn } from '@/lib/utils';

function ResizablePanelGroup({
  className,
  ...props
}: ResizablePrimitive.GroupProps) {
  return (
    <ResizablePrimitive.Group
      data-slot="resizable-panel-group"
      className={cn(
        'flex w-full',
        className
      )}
      {...props}
    />
  );
}

function ResizablePanel(props: ResizablePrimitive.PanelProps) {
  return <ResizablePrimitive.Panel data-slot="resizable-panel" {...props} />;
}

function ResizableHandle({
  withHandle,
  className,
  ...props
}: ResizablePrimitive.SeparatorProps & {
  withHandle?: boolean
}) {
  return (
    <ResizablePrimitive.Separator
      data-slot="resizable-handle"
      className={cn(
        'group/resize flex w-4 shrink-0 justify-center text-border hover:text-primary focus-visible:text-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
        className
      )}
      {...props}
    >
      {withHandle && (
        <div aria-hidden="true" className="mt-4 h-6 w-1 rounded-full bg-current" />
      )}
    </ResizablePrimitive.Separator>
  );
}

export { useDefaultLayout as useResizableLayout } from 'react-resizable-panels';
export { ResizableHandle, ResizablePanel, ResizablePanelGroup };
