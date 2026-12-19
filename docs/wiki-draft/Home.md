# DomDom Inspector

> **Chrome extension** that makes design values visible — hover any element to see color, spacing, radius, and typography, and match them against the design tokens the page itself provides: MUI themes and `:root` CSS variables are detected automatically. Zero configuration.
> Free · Read-only · No network requests · [Support the project ☕](Support-the-Project)

---

## What is this?

DomDom Inspector is a Chrome extension for **designers and engineers** working on any web app — React, MUI, Tailwind, CSS Modules, or plain CSS. Hover over any element to see its computed design values and verify them against the design system the page is built on, without touching source code or a local dev server.

---

## Pages

### For users (English)

| Page | Summary |
|---|---|
| [Background & Problem](Background) | Why this tool was built and what pain it solves |
| [For Designers](For-Designers) | How designers use it to audit live products |
| [For Engineers](For-Engineers) | How engineers use it to debug design drift |
| [Competitive Landscape](Competitive-Landscape) | How it compares to React DevTools and others |
| [Support the Project](Support-the-Project) | Tip jar / donation options |

### For maintainers (日本語)

Internal operations notes, kept in Japanese. No personal or credential information is ever stored here.

| ページ | 内容 |
|---|---|
| [Store Submission Steps](Store-Submission-Steps) | Chrome Web Store へ出展するまでの具体的手順 (登録 → 入力 → 審査 → 公開後) |

---

## Quick start

1. Install from [Chrome Web Store](https://github.com/BoxPistols/domdom-inspector) *(link after publish)*
2. Open any website
3. Click the extension icon → **"Inspect this page"** (or press **Alt+I** on Windows/Linux, **Option+Shift+I** on Mac)
4. Hover over any element — a badge shows its design values. **Click to pin** the selection; **Esc** steps back (closes the component list → unpins → exits)

*localhost works without step 3's button. Turning on **"Allow on all sites"** in the popup additionally enables the right-click **"Inspect this element"** everywhere.*

---

## Key features (v1)

- **Design badge** — computed text color, background, spacing (margin/padding), border-radius, and typography on hover
- **Pin & range** — click to pin an element; `↑` / `↓` (or the badge's arrow buttons) widen / narrow the selection to parent / child
- **Token matching, zero config** — the dictionary is read from the page itself: MUI themes (via ThemeProvider) and CSS variables declared on `:root`. Matched values are annotated with the token or variable name (e.g. `primary.main`); unmatched values are flagged, with the nearest token suggested when one is close
- **Modern color formats** — `lab()` / `oklch()` / `hsl()` colors are read and shown as hex when opaque (semi-transparent colors as `rgba()`; the original value is shown alongside while pinned)
- **Rogue value detection** — spacing that is not a multiple of 4 px is flagged; values that match a token are exempt (the token is authoritative, e.g. a 6 px radius token), and `auto` / `%` margins are shown as written and never flagged
- **What rendered this** — Alt+Click (Option+Click on Mac) lists the components that rendered the element; on React development builds the badge also shows the source file and line (display only)
- **Works everywhere on the page** — open shadow roots and same-origin iframes are inspected too (cross-origin iframes need host permission via "Allow on all sites"), and the overlay renders even on sites with a strict CSP
- **Works on production** — React (dev or production builds) and non-React pages alike
- **Bilingual** — English / Japanese, follows the browser locale, with a temporary language switch in the popup
- **Nothing leaves the page** — the extension makes **no network requests at all** and stores nothing (it doesn't even request the `storage` permission)

Earlier experiments — an "open in editor" jump, a page-wide token-coverage side panel, the component tree and render profiling, and a BYOK AI audit — were **removed** to keep v1 sharp (the code lives in git history; reconsideration notes are in the issues, e.g. [#4](https://github.com/BoxPistols/domdom-inspector/issues/4) / [#5](https://github.com/BoxPistols/domdom-inspector/issues/5) / [#11](https://github.com/BoxPistols/domdom-inspector/issues/11)).
