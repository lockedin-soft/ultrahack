/**
 * Layout numbers for props that take a number of px, not a CSS value (for example Radix sideOffset).
 * Keep SPACING_PX in step with --spacing in src/index.css (Tailwind default: 0.25rem = 4px).
 */

/** One step of the --spacing scale, in px. */
export const SPACING_PX = 4

/** n steps of the --spacing scale, in px. space(2) is the same distance as p-2. */
export const space = (n: number) => n * SPACING_PX

/** The default gap between a trigger and its floating content (popover, menu). */
export const DEFAULT_SIDE_OFFSET = space(1)
