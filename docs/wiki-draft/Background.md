# Background & Problem

## The situation

Modern product teams use React + MUI (or Tailwind, or CSS Modules) to build UIs fast. Design systems define colors, spacing, and typography as design tokens. But in practice, **the live product drifts from the design system** — and nobody has a good way to catch it before it ships.

---

## The pain points we observed

### 1. Designers can't inspect the live app

Browser DevTools are built for engineers. A designer who wants to check if a button uses `primary.main` or `#1565C0` has to open the Elements panel, dig through computed styles, and mentally parse CSS — there's no token-level abstraction.

**Result:** Designers file vague "doesn't look right" tickets. Engineers struggle to reproduce.

### 2. Engineers can't quickly identify which component owns a pixel

React DevTools shows the component tree, but clicking through it to find the component responsible for a specific pixel on screen is tedious. There's no hover-to-identify feature that presents design values alongside component context.

**Result:** "Which component is this, and what color is it actually using?" takes too long to answer.

### 3. Token drift accumulates silently

One-off color fixes (`#1a73e8` instead of `primary.main`), hardcoded spacing (`padding: 14px` instead of `spacing(1.5)`) — these accumulate PR by PR. Design review catches some; most slip through. By the time a design audit happens, hundreds of "rogue values" exist with no easy way to find them.

**Result:** Design system drift is invisible until someone goes looking.

---

## What DomDom Inspector solves (v1)

| Problem | Solution |
|---|---|
| Designers can't read DevTools | Design badge on hover: color chips, spacing readout, border-radius — in plain language. Click to pin, arrows to widen or narrow |
| Token drift is invisible | The page's own MUI theme and `:root` CSS variables become the dictionary automatically → matched values show the token name, off-token values are flagged (with the nearest token when one is close) |
| Only works on localhost | Works on any site — press "Inspect this page" on the tab (or use the shortcut); nothing to configure |

## A deliberately narrow v1

The project tried several bigger features and **removed** them to keep the core sharp: an "open in editor" source jump, a page-wide token-coverage side panel, the component tree, render profiling, and a BYOK AI audit. The code lives in git history, and reconsideration notes live in the issues ([#4](https://github.com/BoxPistols/domdom-inspector/issues/4) / [#5](https://github.com/BoxPistols/domdom-inspector/issues/5) / [#11](https://github.com/BoxPistols/domdom-inspector/issues/11)). What stayed is the piece that works the same on every page: **measure the design values on screen and match them against the design system the page is built on** — with no network requests and nothing stored.

---

## Who built this and why

Built by [@BoxPistols](https://github.com/BoxPistols), a designer-turned-engineer who was tired of the gap between design tools and the browser. The goal is a tool that designers and engineers can both use to have the *same conversation* about the live product — starting with the most universally useful piece: design value measurement.
