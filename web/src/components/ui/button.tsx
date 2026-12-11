import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Slot } from "radix-ui"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-md border border-transparent bg-clip-padding text-ui font-normal whitespace-nowrap transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 motion-safe:active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    // Console design: interactive elements are filled so they stand apart from flat panels.
    // Primary is inverted (light fill, dark text); secondary and outline are filled graphite with a strong line.
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary-hover",
        outline:
          "border-line-strong bg-secondary text-foreground hover:border-muted-foreground hover:bg-accent aria-expanded:bg-accent",
        secondary:
          "border-line-strong bg-accent text-secondary-foreground hover:border-muted-foreground hover:bg-accent-strong aria-expanded:bg-accent-strong",
        ghost:
          "text-text-tertiary hover:bg-secondary hover:text-foreground aria-expanded:bg-secondary aria-expanded:text-foreground",
        destructive:
          "border-destructive/60 bg-destructive/12 text-op-out-foreground hover:border-destructive hover:text-foreground focus-visible:ring-destructive/40",
        warning: "bg-op-degraded text-op-solid-foreground hover:bg-op-degraded-foreground",
        // A filled strip control in a header bar, for example the incident switcher.
        strip:
          "border-line-strong bg-strip text-foreground hover:border-muted-foreground hover:bg-accent aria-expanded:bg-accent",
        // A button that looks like a search field and opens search. The text is the placeholder.
        field:
          "cursor-text justify-start border-line-strong bg-strip text-ui font-normal text-muted-foreground hover:border-muted-foreground hover:text-text-tertiary",
        // Icon-only navigation in the left rail. The current or pressed item is filled.
        rail:
          "rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground aria-pressed:bg-secondary aria-pressed:text-foreground aria-[current=page]:bg-secondary aria-[current=page]:text-foreground",
        link: "text-primary underline-offset-4 hover:underline",
        // A link inside running text. It takes the size of the text around it. The focus ring stays.
        // The size reset is in compoundVariants, so it wins over every size.
        "inline-link":
          "rounded-xs border-0 text-primary underline underline-offset-3 hover:text-primary-hover",
      },
      size: {
        default:
          "h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-md px-2 text-2xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-md px-2.5 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xl: "h-11 gap-2 px-4 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        icon: "size-8",
        "icon-xs":
          "size-6 rounded-md in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-md in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-9",
        // Rail buttons: 40px target with a 20px icon.
        "icon-xl": "size-10 [&_svg:not([class*='size-'])]:size-5",
      },
    },
    compoundVariants: [
      {
        variant: "inline-link",
        class: "h-auto gap-1 p-0 text-[length:inherit] [&_svg:not([class*='size-'])]:size-[1em]",
      },
    ],
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
