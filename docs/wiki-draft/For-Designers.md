# For Designers

DomDom Inspector gives designers superpowers in the browser — no engineering background required.

---

## Workflow: Auditing a deployed product

### Step 1 — Start inspecting

Open the page, click the extension icon, and press **"Inspect this page"** (or use the shortcut: **Alt+I** on Windows/Linux, **Option+Shift+I** on Mac). That's it — the inspector runs on that tab only, reads only what's already in the page, and **sends and stores nothing** (see [SECURITY.md](https://github.com/BoxPistols/domdom-inspector/blob/main/SECURITY.md) for the auditable details).

*localhost works automatically. If you turn on **"Allow on all sites"** in the popup, you can also start from the right-click menu → "Inspect this element" on any page.*

### Step 2 — Hover and read the badge

Hover over any element — a badge shows:

- The **computed colors** (text, background) — `lab()` / `oklch()` / `hsl()` values are translated to hex
- **Spacing** values (margin, padding) in px, with a flag if they are not a multiple of 4 px (`auto` and `%` margins are shown as written, never flagged)
- **Border-radius** and **typography** (font-family, size, weight, line-height)
- When React is present: the **component name** as context (`MuiButton`, `ProductCard`, etc.)

For example:

```
Background:     #c62828  →  error.main  ✓
Padding:        14px  →  ⚠ rogue value (not on the 4px grid)
Border-radius:  8px
Font size:      16px
```

Values that match a design token are annotated with the token name; off-grid spacing is flagged. This tells you exactly where the rendered values diverge from the design system. (The badge compares **values**, not code: a hardcoded `8px` that happens to equal `spacing/1` still reads as a match.)

### Step 3 — Pin and walk the layout

- **Click** an element to pin the selection — it stays put while you read or screenshot it
- `↑` / `↓` (or the arrow buttons on the badge) **widen / narrow** the selection to the parent / child — handy for reaching wrappers that are hard to hover precisely
- **Esc** steps back: it closes an open panel or unpins first; press again to exit

### Step 4 — Token matching is zero config

The dictionary is read **from the page itself**: if the page is built with MUI, the theme (palette / spacing / radius / font sizes) is detected automatically, and CSS variables declared on `:root` are matched too. There is nothing to set up, export, or paste.

---

## Common designer use cases

**Pre-release design QA**
Walk through the staging build before launch. Pin each suspicious element and flag rogue values as GitHub comments or Figma annotations. No DevTools knowledge required.

**Design system drift check**
Hover through the key screens and watch the badges: token names mean the rendered values follow the system; rogue flags show which values sit outside it.

**Handoff verification**
After a component is built, verify that the implementation matches the spec — not just visually but at the token level.

**Stakeholder demos**
Screen-share with a PM and hover over the live product while explaining design decisions. The overlay makes abstract concepts concrete.

---

## What designers don't need to do

- Install Node.js or any dev tooling
- Access the source code
- Have the local dev server running
- Export or maintain a token file — the theme and CSS variables are read from the page
- Ask an engineer to "check that spacing for me"
