# DomDom Inspector

**English** | [日本語](./README.md)

[![CI](https://github.com/BoxPistols/domdom-inspector/actions/workflows/ci.yml/badge.svg?event=pull_request)](https://github.com/BoxPistols/domdom-inspector/actions/workflows/ci.yml)

**Hover any element to see its design values — and match them against your design tokens.**
A zero-config Chrome extension for design measurement on any website: MUI, Tailwind, CSS Modules, or plain CSS.

## Features

- **Inspect mode** (`Alt+I` on Windows/Linux, `Option+Shift+I` on Mac; exit with `Esc`) — hover any element to see a floating badge with its computed design values: text color, background, spacing (margin/padding), border-radius, typography
- **Rogue-value detection** — spacing that is not a multiple of 4px is flagged (`tokenLint.ts`), making design-system drift visible at a glance
- **Design token matching (zero config)** — on MUI pages the theme is auto-detected from `ThemeProvider`; matched values are annotated with the token name, unmatched values flagged as rogue with the nearest token (`muiTheme.ts` / `tokenDict.ts`)
- **MUI theme auto-detection** — when the page uses MUI, the theme (palette / spacing / border radius / font sizes) is read from its `ThemeProvider` and merged into token matching automatically — nothing to paste or configure
- **CSS variable names** — when a value is declared with a CSS variable (`var(--text)`), the badge shows the variable name so you can verify the UI is built on your design tokens
- Rendered-by list (`Alt+Click`, `Option+Click` on Mac) — lists the components that rendered the element. Display only; on React dev builds the badge also shows the source file name and line number
- Shadow DOM and iframes — inspects elements inside open shadow roots and inside iframes
- **Parent/child navigation** — click to pin the selection, then use the badge buttons (or `↑` / `↓`) to widen it to the parent or narrow it to the child; works on any site including plain HTML/CSS (DOM ancestry, not just React)
- Works anywhere — React apps (dev or production build) and non-React pages alike. On React development builds, component names are shown as context (blue = MUI / green = your code / gray = other); design measurement itself never requires React
- **Bilingual** — English / Japanese UI, switches with the browser locale

## What it can read, and what it cannot tell apart

| | React development build | Production site |
|---|---|---|
| Colors, spacing, radius, font sizes | Yes | Yes |
| Declared CSS variable names | Yes | Yes |
| Matches against the MUI theme (token names) | Yes | Yes |
| Matches against CSS variables on `:root` (variable names) | Yes | Yes |
| MUI / your code / other classification | Decided from the source path | Only MUI is told apart, from `Mui…` class names; everything else, your own components included, shows as gray |
| Component names in the Alt+Click list | Yes | No (the list is empty) |
| Source file name and line number | Yes | No |

On pages without React, the colors, spacing, radius, font sizes, declared CSS variable names and matches against CSS variables on `:root` are still read.

The badge shows CSS variable names in two different senses:

- Declared name: the element's own style says `color: var(--text)`. It follows when the variable changes
- Value match: the computed value equals a `:root` variable or an MUI theme value. It also appears when the same value was typed in directly, so it does not prove the variable is used

It cannot tell apart:

- whether a value was written through the theme or typed in directly — both end up as the same value on screen
- whether a value came from sx, styled or an inline style — emotion turns sx and styled into the same kind of class (`css-…`)

> Removed in v0.6.0 — the token coverage side panel. Its dictionary was limited to the MUI theme. Reconsidering it with CSS variables as the dictionary is tracked in issue [#32](https://github.com/BoxPistols/domdom-inspector/issues/32).

> Removed in v0.5.0 — the editor integration (click to open an element's source in your editor, and its settings UI), the component tree, render profiling, Page Vitals, the Markdown report and the BYOK AI audit were deleted. The code remains in the git history. Whether to bring any of them back is tracked in issues [#4](https://github.com/BoxPistols/domdom-inspector/issues/4) / [#5](https://github.com/BoxPistols/domdom-inspector/issues/5) / [#11](https://github.com/BoxPistols/domdom-inspector/issues/11). Adding a mode follows the "4-point wiring" described in `CLAUDE.md`.

## Setup

```sh
pnpm install
pnpm dev        # Development (launches Chrome with auto-reload)
pnpm build      # Output goes to .output/chrome-mv3, then is copied to the sync folder (OneDrive etc.)
pnpm build:only # Build only, without copying to the sync folder
pnpm sync       # Copy the existing output to the sync folder only
pnpm bump:patch # Bump version by +0.0.1 (minor/major also available). Auto-reflected in manifest/zip
pnpm test       # Unit tests (vitest)
pnpm e2e        # Popup smoke tests (playwright, requires pnpm build)
```

Manual loading: after `pnpm build`, open `chrome://extensions` → enable Developer mode → "Load unpacked" → `.output/chrome-mv3`

### Multi-PC dev sync (OneDrive etc.)

`pnpm build` also copies the build output to a sync folder **as real files**, so multiple PCs can share the same unpacked extension (real copies are used because symlinks break under OneDrive sync).

- Files are not rewritten when the content is unchanged, so OneDrive does not upload the same files on every build
- Where no target folder can be found (CI, someone else's clone), the build prints a warning and still succeeds
- Target folder resolution order: `EXT_SYNC_DIR` environment variable → `EXT_SYNC_DIR` in `.env.local` → macOS auto-detection (used when `~/Library/CloudStorage/OneDrive-*/Extensions` resolves uniquely)
- On another PC / OS, write `EXT_SYNC_DIR=/path/to/OneDrive/Extensions` in `.env.local` (`.env.local` is not tracked by git)
- After syncing, on each PC open `chrome://extensions` → "Load unpacked" → `<sync folder>/domdom-inspector`. After updates, click the extension's reload button (⟳)

## Using on deployed sites

Permissions are minimized. Only `localhost` / `127.0.0.1` are enabled automatically by default:

1. Open the site you want to inspect, click the extension icon → "Inspect this page"
2. Inspecting starts right away with no permission prompt. The shortcut (Alt+I on Windows and Linux, Option+Shift+I on Mac) does the same. It runs on the temporary access (`activeTab`) Chrome gives to that tab when you press the button or the shortcut
3. To use the right-click item on any site without pressing the button first, turn on the "Allow on all sites" switch in the popup (optional)

The extension only reads the page — it never stores page content and never executes remote code. It issues no network requests at all and stores nothing. `pnpm check:submission` scans the shipped JS to confirm it contains no `fetch` / `XMLHttpRequest` / `WebSocket` / `sendBeacon`. See [`SECURITY.md`](./SECURITY.md).

## Shortcuts

- `Alt+I` (Windows and Linux) / `Option+Shift+I` (Mac) — toggle inspect mode (rebindable at `chrome://extensions/shortcuts` via "Change the shortcut…" under "How to use" in the popup)
- `Alt+Click` (`Option+Click` on Mac) — list the components that rendered the element
- Click — pin the selection. The badge then shows buttons to widen it (parent), narrow it (child) or go back to picking by hover. Click it again to unpin
- `↑` / `↓` — widen to the parent / narrow to the child, with or without pinning
- `Esc` — unpin; if nothing is pinned, exit inspect mode

The popup shows the actual bindings from `chrome.commands.getAll()` in OS-native notation (Alt+I on Windows, ⌥⇧I on Mac).

## i18n

English (`default_locale`) and Japanese via `chrome.i18n`, switching automatically with the browser's UI language.
- Catalogs: `public/_locales/{en,ja}/messages.json` (single source of truth)
- The MAIN world cannot use extension APIs, so the bridge (ISOLATED) resolves strings via `browser.i18n` and injects them via postMessage. English defaults live in code, so everything works even before resolution
- The popup fills strings via `data-i18n` attributes; help shows the English/Japanese block matching the UI language
- To check the UI, the "Language" switch at the bottom of the popup changes it to Japanese or English for a while. It applies to the popup and that tab's badge, and reloading the tab returns to Chrome's language (nothing is stored)

## Store distribution (Chrome Web Store)

Public listing, all regions. **Every publishing step is consolidated in [`PUBLISHING.md`](./PUBLISHING.md).** Listing copy and permission-justification drafts are in `STORE_LISTING.md`; the privacy policy text is in `PRIVACY.md`. Icons are in `public/icon/{16,32,48,96,128}.png`.

Build the distribution zip with `pnpm zip` (→ `.output/domdom-inspector-<version>-chrome.zip`).

## Architecture

```
entrypoints/
  inspector.content.ts  MAIN world / document_start. Establishes the hook + inspector core
  bridge.content.ts     ISOLATED world. Relays toggle commands + injects i18n
  background.ts         Keyboard shortcut and context menu → commands to tabs; keeps on/off in sync across frames
  popup/                Target page status, start inspecting, all-sites switch, help
src/
  hook.ts            Piggybacks on __REACT_DEVTOOLS_GLOBAL_HOOK__ (never installs it)
  fiber.ts           Element info resolution (3-tier fallback: design-only / safe / dev)
  ownerStack.ts      Reads the JSX location from React 19 Owner Stacks (display only)
  source.ts          Normalizes how a source location is written (display only)
  muiTheme.ts        Finds the MUI theme through Fiber
  designStyle.ts     Design value extraction from computed styles (pure functions)
  cssVars.ts         Recovers the CSS variable name declared behind a value
  tokenDict.ts       Token dictionary building and matching (pure functions)
  tokenLint.ts       4px grid rogue-value detection (pure functions)
  classify.ts        MUI / first-party / third-party classification (pure functions)
  overlay.ts etc.    Shadow-DOM-isolated highlight / design badge (overlayDom / overlayFormat / overlayStyles)
  inspector.ts       Inspect mode state machine
  matches.ts         Default target origins (localhost / 127.0.0.1)
  types.ts           Shared types and default strings
```

Element info resolves with a 3-tier fallback: no React → computed styles only (`isReact:false`) / production React → class-name inference + design values / dev React → component names also resolved. **Design measurement does not depend on React.**

### Known limitations

- On production builds, first-party component names are fundamentally unavailable (design measurement works on all builds)
- RSC (Server Components) have no client-side Fiber, so component names are out of scope for them
- Sandboxed iframes (opaque origin) are not injected (blob/srcdoc iframes are supported)

## Documents

| Purpose | File |
|------|---------|
| Development guide (architecture / conventions / pitfalls / test strategy) | [`CLAUDE.md`](./CLAUDE.md) |
| Security (audit evidence / threat model / permission justification) | [`SECURITY.md`](./SECURITY.md) |
| Distribution (A: local zip / B: Chrome Web Store) | [`PUBLISHING.md`](./PUBLISHING.md) |
| Store listing & privacy | [`STORE_LISTING.md`](./STORE_LISTING.md) / [`PRIVACY.md`](./PRIVACY.md) |
| Phase plan (future features) | [`docs/ROADMAP.md`](./docs/ROADMAP.md) |
