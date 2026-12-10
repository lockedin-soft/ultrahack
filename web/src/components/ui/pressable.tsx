import * as React from "react"
import { Slot } from "radix-ui"

/**
 * A clickable surface with no look of its own: list rows, timeline rows, map pins, diagram nodes.
 * It gives the DS button reset, focus ring, disabled state and cursor; the caller's class sets the look.
 * Use Button for anything that should look like a button.
 */
function Pressable({
  asChild = false,
  type = "button",
  ...props
}: React.ComponentProps<"button"> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button"
  return <Comp data-slot="pressable" type={type} {...props} />
}

export { Pressable }
