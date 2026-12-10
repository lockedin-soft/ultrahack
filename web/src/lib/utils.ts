import { createCn } from "cn/config"

/**
 * Class merging that knows the DS theme. Without this, custom tokens such as
 * text-ui or text-2xs look like text colours, and a later text-foreground drops them.
 * Keep these lists in step with the @theme blocks in src/index.css.
 */
export const cn = createCn({
  extend: {
    theme: {
      text: ["3xs", "2xs", "ui", "md", "title", "wordmark", "display", "counter", "glyph-1", "glyph-2", "glyph-3"],
      leading: ["none", "tight", "snug", "normal", "relaxed", "loose", "row-sm", "row"],
      tracking: ["tighter", "tight", "wide", "widest", "spaced"],
      radius: ["xs"],
      shadow: ["float", "menu", "sheet"],
      ease: ["standard", "emphasized", "out"],
      breakpoint: ["narrow", "compact", "mid", "full", "wide"],
      color: [
        "primary-hover", "text-secondary", "text-tertiary", "text-faint", "accent-strong",
        "op-out", "op-degraded", "op-normal", "op-unknown",
        "op-out-foreground", "op-degraded-foreground", "op-normal-foreground",
        "iq-conflict", "iq-ring", "tile", "strip", "line-strong", "scrim",
      ],
    },
  },
})
