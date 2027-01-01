# CLAUDE.md

## What this is

**ebook-reader-lite** is a fork of the ッツ (ttu) Ebook Reader
([ttu-ttu/ebook-reader](https://github.com/ttu-ttu/ebook-reader), remote `upstream`), made for
one consumer: **[Yomimoto](https://github.com/blastrock/yomimoto)**, a Flutter/Android app for
reading Japanese with instant dictionary lookup and Anki card creation (itself a fork of
jidoujisho, which is why some comments here say "the jidoujisho app"). The Yomimoto checkout
normally sits next to this one, at `../yomimoto`.

It is not deployed as a website. Yomimoto embeds the static build:

- `tool/fetch_ttu.sh` (in Yomimoto) downloads a release zip of this repo, pinned in
  `tool/ttu.lock`, into `assets/ttu-ebook-reader/`.
- The app serves it through a `WebViewAssetLoader` on `https://appassets.androidplatform.net` and
  shows it in `flutter_inappwebview`. The WebView is Chromium; nothing else matters.
- Books live in the WebView's IndexedDB, which stays the source of truth. The app keeps a
  database mirror of the library and drives everything through the host protocol below. It never
  injects JS: anything new the app needs is a new command or event here.

The "lite" is the point of the fork: here ttu is **only the reader**. The library (shelf,
import, deletion, covers) and anything else that is collection management belong to the Flutter app,
which runs ttu's own import code through the headless `/host` route. ttu's book manager, cloud sync,
statistics, custom reading point and events for browser extensions are gone; the stores they used
stay in the `books` database, unused, so that its version does not change. Do not build collection
features here; expose a command for the app instead.

Upstream is in maintenance mode: its own commits are mostly `renovate[bot]` dependency bumps, and
this fork does not follow them.

### Fork ground rules

- **Change whatever needs changing.** Staying close to upstream is not a goal, nor is being able to
  rebase onto it: edit, restructure or delete upstream code when that gives the better reader. The
  code that talks to the app lives under `apps/web/src/lib/host/`.
- **The host code is inert outside the app.** It is gated on `isHost()`
  (`window.flutter_inappwebview` exists). In a normal browser the reader opens a book at
  `b.html?id=N`, but nothing there imports one.
- Upstream's deploy workflow, Dockerfile, nginx config and docker-compose are leftovers. They are
  unused.

## The host overlay (`apps/web/src/lib/host/`)

| File                 | Role                                                                                                                         |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `host-bridge.ts`     | Transport, `isHost()`, `PROTOCOL_VERSION`, command registry                                                                  |
| `host-init.ts`       | `initHost()`, called from the root `+layout.svelte`; wires everything and sends `ready`                                      |
| `host-debug.ts`      | Fake host for desktop browsers (see Testing)                                                                                 |
| `host-styles.ts`     | `ttu-host` class on `<html>`, unselectable ruby annotations, selection colour                                                |
| `host-page.ts`       | `nextPage` / `prevPage` (the reader page hands over its `PageManager`)                                                       |
| `host-lookup.ts`     | Tap-to-lookup: the `tap` event, `highlight`, `clearSelection`, `getSelectedText`, `getContext`                               |
| `host-position.ts`   | Tap positions in bookmark units, the `peek` URL parameter                                                                    |
| `host-theme.ts`      | `setTheme`: the app sets the reader's colours (`withHostTheme`, hooked into the reader page)                                 |
| `host-view.ts`       | `HostView`: what the host needs from the open book, in either view mode (`host-view-paged.ts`, `host-view-continuous.ts`)    |
| `host-highlights.ts` | Highlights, kept as places in the whole book and shown again when other elements are displayed                               |
| `host-search.ts`     | Search in the open book: `find`, `showMatch`, `endSearch`                                                                    |
| `host-open.ts`       | `prepareReader` and `openBook`: opening a book in a page already loaded                                                      |
| `host-library.ts`    | Library commands, run on the empty `/host` route in a headless WebView: `listBooks`, `getCover`, `importBooks`, `deleteBook` |

**Import.** `importBooks` reads each file's title first (`read-book-title.ts`, which shares the
loaders' title rules) and skips, without loading it, a book whose title is already stored or
earlier in the same import. It replies `{ imported, skipped }` (titles).

**Opening ahead.** The app keeps a hidden WebView on `/host`. `prepareReader({ id })` loads the
reader's code there and opens the book `id` completely: `requestAnimationFrame` does fire in a hidden
WebView. `openBook({ id, peek })` then goes to a book with `goto`, without loading a page, or has
nothing to do if it is the one prepared. It resolves once the book is shown. The importer and its
libraries are only loaded by `importBooks`, for the start of the page to stay short.

**Places.** `HostView` speaks of points (`DomPoint`) in the _whole_ sections of the book, never of
what is displayed: in paged mode that is a copy of a few pages. A displayed place becomes one with
`toReference`, and ranges become displayed ones with `toDisplayed`.

**Transport.** Events go to the app with
`flutter_inappwebview.callHandler('ttuHost', { type, ...payload })` (`sendToHost`, which waits for
the platform to be ready). Commands are registered with `registerHostCommand` and exposed as
`window.ttuHost.<name>(args)`; the app calls them with `callAsyncJavaScript` and awaits the result.

**Events:** `ready` (`protocolVersion`, `route`), `tap` (`text` of the paragraph, `offset` in it,
`x`, `y`, `position`; a tap on nothing sends `offset: -1`), `exit` (the Exit entry that replaces
Manage in the reader and settings headers).

**Colours.** `setTheme(option)` takes a whole `ThemeOption` of CSS colours and refuses anything
less. The reader then uses them instead of the theme chosen in ttu's settings, which stays stored
but has no effect in the app. They are kept in `localStorage.ttuHostTheme`, so a book opens in the
last colours set before the app has spoken. Only the reader page is hooked: the settings page has
its own colours (`app.scss`).

**Sentence context.** `getContext({ paragraphs })` returns the last tapped paragraph and up to
`paragraphs` paragraphs before it, oldest first, for Yomimoto's sentence explanation. Each is its
text with furigana written `kanji(reading)` (one parenthesis per `<rt>`, `<rp>` dropped).
Paragraphs are found as the tap finds them (`findParagraph`) and never cross the book section
(`.ttu-book-html-wrapper`), so both view modes give the same answer. Empty until a tap.

**Protocol version.** `PROTOCOL_VERSION` in `host-bridge.ts` mirrors `TtuBridge.protocolVersion`
in Yomimoto's `lib/src/media/sources/ttu_bridge.dart`. Bump **both** whenever an event or
command changes shape; a mismatch shows a snackbar in the reader. The app side of the protocol
is `ttu_bridge.dart`, `ttu_host_operations.dart` (the headless `/host` WebView) and
`reader_ttu_source.dart`, all in that directory.

**Positions and peek.** A `tap`'s `position` is in bookmark units (`exploredCharCount`): ttu's
character count, which only counts Japanese characters (`get-character-count.ts`). It is computed
through `BookmarkManager.charCountAtRange`, a hook added to both view modes' bookmark managers.
`b.html?id=N&peek=<position>` opens a book at that position and saves no bookmark for the whole
session (auto-bookmark and the manual bookmark are both suppressed); Yomimoto uses it to show a
stashed word in context.

In host mode the book manager and statistics are not reachable: the app owns the library.

## The paged view (`apps/web/src/lib/components/book-reader/book-reader-paged/`)

Laying out a whole chapter takes ten seconds on an e-ink tablet, so only a few pages are ever in the
DOM: the one shown, 2 before and 3 after, cut from the chapter at the start of a page.

| File                       | Role                                                                                                                      |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `section-text.ts`          | Places in a section as offsets (characters without furigana, images and `<br>` counting for one) and their bookmark units |
| `page-window.ts`           | `cutWindow` copies a part of a section so that it is laid out as in the whole; `findPageStarts`                           |
| `page-table.ts`            | `PageTable`: where the pages of a section start; `extendTable` measures the next few                                      |
| `page-cache.ts`            | The `ttu-pages` database                                                                                                  |
| `measure-ahead.ts`         | Measures the current, next and previous sections while the browser is idle                                                |
| `paged-reader.ts`          | `PagedReader`: opens, turns, lays out again. No Svelte                                                                    |
| `book-reader-paged.svelte` | The elements, the settings, the keys, the bookmark icon                                                                   |

- **Same breaks as the whole chapter.** What began on an earlier page does not begin again in a
  window (no margin, padding, border or indent), and the last page of a window is never shown: a
  paragraph may be cut on it. `e2e/pages.spec.ts` compares every page with the whole chapter.
- **Styles that look at what comes before** still work: an empty, hidden copy of the previous element
  stands before the first one of a window (`:first-child`, `+`), and `continued-rules.ts` undoes the
  book's `::before`, `::first-line` and `::first-letter` on a block that began earlier.
- **The displayed pages win.** A window's breaks are compared with the table, and the table is
  corrected, with a warning (`The pages of section N have moved`): in normal use it must never
  appear. When the breaks depend on where a window starts (`:nth-child` can do that), the section is
  `unstable`: its windows then start with the page shown, so that the text goes on from the one
  before. The page being read is never changed by the idle refresh.
- **A new layout makes what was started for the old one void**: `invalidateLayout` changes the
  `epoch`, which is checked after every wait.
- **Pages are measured in the flow of the page**, in a wrapper of no size. In an absolutely positioned
  element, Chromium gives a line with furigana another height.
- **`ttu-pages`** keeps, for each book, the prepared style sheet and the characters of each section,
  and for its last four layouts the page tables. Everything in it can be worked out again. Its key
  holds every value of `ReaderStyle`: a new setting that can move a page break goes in
  `ReaderStyle`. Bump `PAGE_LAYOUT_VERSION` when cutting, measuring or `format-style-sheet.ts`
  change.
- A bookmark is the exact count before the page's first character.

## Commands

Run from the repo root unless noted. Node and pnpm versions are pinned (`engine-strict=true`; CI
uses the versions in `.github/workflows/ci.yml`).

```sh
pnpm install
(cd apps/web && pnpm svelte-kit sync)   # after install, as CI does
pnpm dev                                # vite dev server
pnpm build                              # → apps/web/build/, the tree Yomimoto ships
pnpm eslint .                           # from the root, NOT apps/web
pnpm format                             # prettier --write .
(cd apps/web && pnpm test:e2e)          # needs pnpm build first; playwright install chromium once
```

CI (`ci.yml`, every push and pull request) runs `pnpm eslint .`, `pnpm build` and the end-to-end
tests. Upstream's `pnpm check` (svelte-check) already fails with 25 errors; it is not
expected to pass, but do not add new errors to it.

To try a change in the app: `tool/fetch_ttu.sh --local ../ebook-reader-lite` from the Yomimoto
checkout builds this tree and installs it as the app's assets.

## Testing

- **In a desktop browser:** set `localStorage.ttuHostDebug = '1'` and reload. A fake host logs
  every event to the console, and commands can be called as `window.ttuHost.<command>({...})`.
- **End-to-end (Playwright, `apps/web/e2e/`):** runs against the build served by
  `python3 -m http.server`, Chromium only. A recording `flutter_inappwebview` is defined before
  the app loads (so the reader runs in host mode and events land in `window.__hostEvents`), and two
  fixture EPUBs are generated in `fixture-book.ts`: a small one, and one with a long chapter. What
  depends on the view mode runs in both. A change to tap positions, peek, search or pages should come
  with a case here. `bundle.ts` gives a page a module of `src/lib`, to test it alone. The suite also
  passes with `--fully-parallel --workers=6`, in half the time.
- Anything involving the real WebView (volume keys, the asset loader, the snackbar) is checked on
  a device or emulator through Yomimoto.

Known quirks, all harmless: the SvelteKit service worker fails to register under the asset loader
(an `Uncaught (in promise) TypeError` in the WebView console; do not chase it), and tapping
a word while other text is selected (by a long press) starts a lookup instead of only dismissing,
because the tap's mousedown clears the selection before `click` fires. The looked-up word itself is
highlighted, not selected.

## Conventions

- **Svelte 4** in `apps/web` (the root `package.json`'s Svelte 5 is only for the ESLint tooling):
  no runes. TypeScript, RxJS stores in `$lib/data/store`, Tailwind.
- Every `.ts` file starts with the BSD-3-Clause header (`@license BSD-3-Clause`, `Copyright (c)
<year>, ッツ Reader Authors`), enforced by ESLint. Copy it from a neighbouring file.
- Prettier: single quotes, no trailing commas, 100 columns.
- Commit messages are Conventional Commits (`commitlint`). Overlay work uses the `host` scope:
  `feat(host): ...`, `test(host): ...`; workflow changes are `ci: ...`.
- Spelling is British in comments and identifiers (`initialise`, `colours`), matching Yomimoto.

## Version control and releases

This is a **git-colocated jj repo**; prefer `jj`. `main` is the fork's branch, remotes are
`origin` (blastrock/ebook-reader-lite) and `upstream`. jj does not run git hooks, so husky's
`commit-msg` (commitlint) and `pre-commit` (lint-staged) never fire: run `pnpm eslint .` and
prettier yourself before committing, and write the commit message in the conventional format by
hand.

Releases are `vX.Y.Z` tags. Pushing one runs `release.yml`, which builds and publishes
`ebook-reader-lite-vX.Y.Z.zip` as a GitHub release. Then, in Yomimoto,
`tool/fetch_ttu.sh --update vX.Y.Z` re-pins `tool/ttu.lock`, which is committed there. Create the
tag locally; pushing commits and tags is left to the user.

A protocol change is a minor release, not a major one: the tag's version does not track
`PROTOCOL_VERSION`.
