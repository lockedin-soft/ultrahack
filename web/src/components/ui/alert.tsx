import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const alertVariants = cva(
  "group/alert relative grid w-full gap-0.5 rounded-lg border px-2.5 py-2 text-left text-sm has-[>svg]:grid-cols-[auto_1fr] has-[>svg]:gap-x-2 *:[svg]:row-span-2 *:[svg]:translate-y-0.5 *:[svg]:text-current *:[svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-card text-card-foreground",
        destructive:
          "bg-card text-destructive *:data-[slot=alert-description]:text-destructive/90 *:[svg]:text-current",
        // Operational warning, for example a degraded asset or a check that is not met.
        degraded:
          "border-op-degraded/50 bg-op-degraded/6 text-op-degraded-foreground *:data-[slot=alert-description]:text-text-secondary",
        // Operational state that is normal or confirmed, for example a proposed resolution.
        normal:
          "border-op-normal/65 bg-op-normal/6 text-foreground *:data-[slot=alert-description]:text-text-secondary *:[svg]:text-op-normal",
        // Information quality: sources disagree or a fact is not confirmed. Violet, never an alarm colour.
        conflict:
          "border-iq-conflict/55 bg-iq-conflict/10 text-iq-conflict *:data-[slot=alert-description]:text-text-secondary",
        // Quoted text, for example an instruction or a reply from a crew. No status colour.
        quote:
          "bg-background text-foreground *:data-[slot=alert-description]:text-text-secondary",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Alert({
  className,
  variant,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  return (
    <div
      data-slot="alert"
      role="alert"
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  )
}

function AlertTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-title"
      className={cn(
        "font-heading font-medium group-has-[>svg]/alert:col-start-2 [&_a]:underline [&_a]:underline-offset-3 [&_a]:hover:text-foreground",
        className
      )}
      {...props}
    />
  )
}

function AlertDescription({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-description"
      className={cn(
        "text-sm text-balance text-muted-foreground narrow:text-pretty [&_a]:underline [&_a]:underline-offset-3 [&_a]:hover:text-foreground [&_p:not(:last-child)]:mb-4",
        className
      )}
      {...props}
    />
  )
}

export { Alert, AlertTitle, AlertDescription }
