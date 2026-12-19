# For Engineers

DomDom Inspector is a zero-configuration Chrome extension that surfaces computed design values — including token matching and rogue-value detection — on any React or non-React page.

---

## Core capabilities (v1)

### Design style inspector

Start with the popup's **"Inspect this page"**, the shortcut (**Alt+I** on Windows/Linux, **Option+Shift+I** on Mac), or — with "Allow on all sites" on — the right-click menu. Hover over any element to read computed design values without opening DevTools:

- **Colors** — text and background; `lab()` / `oklch()` / `hsl()` are resolved and shown as hex when opaque, as `rgba()` when semi-transparent (the original value is shown alongside while pinned)
- **Spacing** — margin and padding in px, with a rogue-value flag for values that are not a multiple of 4 px. Values that match a token are exempt (the token is authoritative, e.g. a 6 px radius token); `auto` and `%` margins are shown as written and never flagged
- **Border-radius** and **typography** — font-family, size, weight, line-height
- **Click to pin** the selection; `↑` / `↓` or the badge's arrow buttons widen / narrow it to parent / child; `Esc` steps back (component list → unpin → exit)

When React is present in the page, the **component name** is shown as context. Design measurement itself never requires React.

### Token matching — zero config

The matching dictionary is built **from the page itself**:

- When the page uses MUI, the theme (palette / spacing / border radius / font sizes) is read from its ThemeProvider automatically — including CSS-variables mode, with `rem` spacing converted via the root font size
- CSS variables declared on `:root` join the dictionary too, so non-MUI design systems get matching for free

Matched values are annotated with the token or variable name (e.g. `primary.main`). Unmatched **colors** are always flagged, with the nearest token suggested when one is close. Size values **far from every token** (layout-driven `100px` and the like) are deliberately left unjudged — no false noise — and keep only the grid check. This works on deployed production builds — no source maps or dev server needed.

### What rendered this (Alt+Click)

Alt+Click (Option+Click on Mac) lists the components that rendered the element. On **React development builds** the badge also shows the source file and line — display only, as a pointer for where to look in your editor.

### Robust where pages are hostile

- **Open shadow roots** are pierced to the innermost element; closed roots stop at the host
- **iframes** are inspected, and inspect mode stays in sync across frames. With plain `activeTab`, cross-origin iframes can't be injected (the extension falls back to the top frame); inspecting them needs host permission via "Allow on all sites"
- The overlay is applied via `adoptedStyleSheets`, so it renders even on sites with a **strict CSP** (`style-src` without `unsafe-inline`)

---

## Architecture notes (for trust)

The extension uses two content script worlds:

- **MAIN world** — runs in the same JS context as the page. Reads React's Fiber tree (when present) and the page's theme / CSS variables, in memory only.
- **ISOLATED world** — bridges toggle commands and i18n from the browser extension API to the MAIN world via `window.postMessage`.

**The extension makes no network requests at all and stores nothing.** The shipped JavaScript contains no `fetch`, `XMLHttpRequest`, `WebSocket` or `sendBeacon` call, the `storage` permission is not even requested, and no remote code is loaded. (One historical note: if you upgraded from a pre-0.5.0 build, its old settings remain in `chrome.storage.local` until you uninstall — the current version can neither read nor delete them.) All of this is reproducible by grep — see [SECURITY.md](https://github.com/BoxPistols/domdom-inspector/blob/main/SECURITY.md); the repository's `check:submission` script scans the shipped JS on every pull request.

Permissions are minimal: `activeTab` (inspect the one tab you pressed the button on), `scripting`, `contextMenus`, and `optional_host_permissions` that are **not granted by default** (requested only when you turn on "Allow on all sites").

---

## Works on production

- Design measurement (`computed style`), token matching, and rogue detection work on any build — dev or production
- Component names: available in dev builds; best-effort in production (where React strips debug names, the badge says so instead of guessing)
- Earlier experiments — "open in editor", a page-wide coverage panel, the component tree, render profiling — were **removed from the shipped extension** (code in git history; reconsideration notes in the issues)

---

## Keyboard & mouse

| Input | Action |
|---|---|
| `Alt+I` (Win/Linux) / `Option+Shift+I` (Mac) | Toggle inspect mode |
| Click | Pin / unpin the selection |
| `↑` / `↓` | Widen / narrow the selection (parent / child) |
| `Alt+Click` (`Option+Click` on Mac) | List the components that rendered the element |
| `Esc` | Step back: close the component list → unpin → exit |

*(The shortcut can be remapped at `chrome://extensions/shortcuts`. No keyboard needed: the popup button and the right-click menu cover everything.)*
