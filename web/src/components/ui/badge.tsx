import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Slot } from "radix-ui"

const badgeVariants = cva(
  "group/badge inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-4xl border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg:not([class*='size-'])]:size-3",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground [a]:hover:bg-primary/80",
        destructive:
          "bg-destructive/10 text-destructive focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:focus-visible:ring-destructive/40 [a]:hover:bg-destructive/20",
        outline:
          "border-border text-foreground [a]:hover:bg-muted [a]:hover:text-muted-foreground",
        ghost:
          "hover:bg-muted hover:text-muted-foreground dark:hover:bg-muted/50",
        link: "text-primary underline-offset-4 hover:underline",
        // Status badges. Colour means operational state only (see Foundations > Colors).
        out: "border-op-out/50 text-op-out-foreground",
        degraded: "border-op-degraded/50 text-op-degraded-foreground",
        normal: "border-op-normal/45 text-op-normal-foreground",
        unknown: "border-op-unknown text-text-tertiary",
        conflict: "border-iq-conflict/55 text-iq-conflict",
        // Solid alarm count, for example the unread count on the rail.
        alert: "border-transparent bg-op-out font-bold text-op-solid-foreground tabular-nums",
        notification: "border-transparent bg-primary font-bold text-primary-foreground tabular-nums",
        // Quiet provenance marker such as "AI proposed": hollow dot + tertiary text, no box.
        marker: "h-auto border-transparent px-0 py-0 font-normal text-text-tertiary",
        // Counter: a number next to a label or tab.
        count: "min-w-5 justify-center rounded-sm border-line-strong px-1.5 font-semibold text-text-secondary tabular-nums",
        // Counter of open conflicts. Violet, because a conflict is not an alarm.
        "conflict-count": "min-w-5 justify-center rounded-sm border-iq-conflict/55 px-1.5 font-semibold text-iq-conflict tabular-nums",
        // Neutral status as plain text: no box, no colour.
        plain: "border-transparent px-0 font-normal text-muted-foreground",
      },
      // The default shape is a pill (rounded-4xl in the base). square: a small radius for tags in dense rows.
      shape: {
        square: "rounded-sm",
      },
      size: {
        default: "",
        sm: "h-4 min-w-4 px-1 text-3xs",
        // Small status tag in a row or claim header.
        tag: "text-3xs font-semibold",
        // Incident level (L1 to L3) in the header and in lists.
        md: "h-6 min-w-7 px-1 text-ui",
        lg: "h-7 min-w-8 px-1 text-ui",
      },
      // Text weight. strong: a semibold label, for example a level or a count that must stand out.
      weight: {
        default: "",
        strong: "font-semibold",
      },
    },
    defaultVariants: {
      weight: "default",
      variant: "default",
      size: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  shape,
  size = "default",
  weight = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span"

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant, shape, size, weight }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
