/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { expect, test, type Page } from '@playwright/test';
import { buildTinyEpub, CHAPTER_1, CHAPTER_2 } from './fixture-book';
import {
  charBox,
  collectPageErrors,
  ensureFixtureBook,
  installRecordingHost,
  openBook,
  readBookmark,
  setViewMode,
  tapCharacter,
  ttuCount,
  turnPages,
  VIEW_MODES
} from './helpers';

interface Match {
  before: string;
  match: string;
  after: string;
  place: number;
  isLater: boolean;
  locator: { section: number; start: number; length: number };
}

interface Results {
  matches: Match[];
  truncated: boolean;
}

/** The name searched for: once in chapter 1, three times in chapter 2 (see fixture-book.ts). */
const NAME = '田中';

const countOf = (paragraphs: string[]) =>
  paragraphs.reduce((sum, p) => sum + ttuCount(p.replace(/<rt>.*?<\/rt>/g, '')), 0);

/** ttu's character counts of chapter 1 and of the whole book. */
const chapter1Count = countOf(['第1章', ...CHAPTER_1]);
const bookCount = chapter1Count + countOf(['第2章', ...CHAPTER_2]);

/** Position of `目` in `目標の言葉`, chapter 2 (see positions.spec.ts). */
const TARGET = 4167;

function find(page: Page, text: string, limit = 1000) {
  return page.evaluate(([text, limit]) => window.ttuHost!.find({ text, limit }), [
    text,
    limit
  ] as const) as Promise<Results>;
}

function showMatch(page: Page, match: Match) {
  return page.evaluate((locator) => window.ttuHost!.showMatch({ locator }), match.locator);
}

function endSearch(page: Page) {
  return page.evaluate(() => window.ttuHost!.endSearch({}));
}

/** The text marked as the match shown, and whether all of it is on screen. */
function mark(page: Page) {
  return page.evaluate(() => {
    const ranges = [...(CSS.highlights.get('ttu-host-search') ?? [])] as Range[];
    return {
      text: ranges.map((range) => range.toString()).join(''),
      onScreen: ranges.every((range) => {
        const box = range.getBoundingClientRect();
        return (
          box.width > 0 &&
          box.left >= 0 &&
          box.top >= 0 &&
          box.right <= window.innerWidth &&
          box.bottom <= window.innerHeight
        );
      })
    };
  });
}

/** The text under a point of the page, to tell whether the same page is shown. */
function screenText(page: Page) {
  return page.evaluate(() => {
    const texts: string[] = [];
    for (let x = 100; x < 800; x += 100) {
      for (let y = 100; y < 1000; y += 100) {
        const caret = document.caretRangeFromPoint(x, y);
        texts.push(`${caret?.startContainer.textContent?.slice(0, 12)}@${caret?.startOffset}`);
      }
    }
    return texts;
  });
}

async function bookmarkCount(page: Page, id: number) {
  const bookmark = (await readBookmark(page, id)) as { exploredCharCount?: number } | null;
  return bookmark?.exploredCharCount ?? 0;
}

/** Longer than ttu waits before it saves a page by itself. */
const AUTO_SAVE = 3500;

for (const viewMode of VIEW_MODES) {
  test.describe(`search (${viewMode})`, () => {
    let errors: string[];
    let id: number;

    test.beforeEach(async ({ page }) => {
      errors = collectPageErrors(page);
      await installRecordingHost(page);
      await setViewMode(page, viewMode);
      id = await ensureFixtureBook(page);
    });

    test.afterEach(() => {
      expect(errors).toEqual([]);
    });

    test('finds the text in every chapter, across furigana', async ({ page }) => {
      await openBook(page, id);
      const { matches, truncated } = await find(page, NAME);

      const [first, ...rest] = matches.map((m) => m.locator.section);
      expect(rest).toHaveLength(3);
      expect(rest.every((section) => section === rest[0] && section > first)).toBe(true);
      expect(matches.every((m) => m.match === NAME)).toBe(true);
      expect(truncated).toBe(false);
    });

    test('gives the text around, within the paragraph', async ({ page }) => {
      await openBook(page, id);
      const { matches } = await find(page, NAME);

      expect(matches[0].before).toBe('これは試験のための');
      expect(matches[1].before).toBe('その日、');
      expect(matches[1].after.startsWith('は「田中です」と言った。')).toBe(true);
      expect(matches[1].after).toHaveLength(40);
      expect(matches[3].before).toHaveLength(40);
    });

    test('says where each match is, in percent', async ({ page }) => {
      await openBook(page, id);
      const places = (await find(page, NAME)).matches.map((m) => m.place);

      expect(places).toEqual([...places].sort((a, b) => a - b));
      expect(places.every((place) => Number.isInteger(place) && place >= 0 && place < 100)).toBe(
        true
      );
      expect(places[0]).toBeGreaterThan(0);
      expect(places[3]).toBeGreaterThan(places[1]);
    });

    test('everything after the first page is later', async ({ page }) => {
      await openBook(page, id);
      const { matches } = await find(page, NAME);
      expect(matches.map((m) => m.isLater)).toEqual([true, true, true, true]);
    });

    test('nothing is later at the end of the book', async ({ page }) => {
      await openBook(page, id, bookCount - 1);
      const { matches } = await find(page, NAME);
      expect(matches.map((m) => m.isLater)).toEqual([false, false, false, false]);
    });

    test('a match on the screen is not later', async ({ page }) => {
      await openBook(page, id);
      const { matches } = await find(page, '第1章');
      expect(matches.map((m) => m.isLater)).toEqual([false]);
    });

    test('counts a repeated text without overlap', async ({ page }) => {
      await openBook(page, id);
      const { matches } = await find(page, 'ああ');
      expect(matches).toHaveLength(2);
      expect(matches[1].locator.start - matches[0].locator.start).toBe(2);
    });

    test('stops at the limit', async ({ page }) => {
      await openBook(page, id);
      const cut = await find(page, '試験', 5);
      expect(cut.matches).toHaveLength(5);
      expect(cut.truncated).toBe(true);

      const exact = await find(page, NAME, 4);
      expect(exact.matches).toHaveLength(4);
      expect(exact.truncated).toBe(false);
    });

    test('does not search the furigana', async ({ page }) => {
      await openBook(page, id);
      expect(await find(page, 'たなか')).toEqual({ matches: [], truncated: false });
    });

    test('a newer search stops the older one', async ({ page }) => {
      await openBook(page, id);
      const counts = await page.evaluate(async () => {
        const results = (await Promise.all([
          window.ttuHost!.find({ text: '試験', limit: 1000 }),
          window.ttuHost!.find({ text: '田中', limit: 1000 })
        ])) as { matches: unknown[] }[];
        return results.map((result) => result.matches.length);
      });
      expect(counts).toEqual([0, 4]);
    });

    test('changes nothing on screen', async ({ page }) => {
      await openBook(page, id);
      const before = await charBox(page, 'これは試験', 0);
      await find(page, NAME);
      expect(await charBox(page, 'これは試験', 0)).toEqual(before);
    });

    test('shows each match on screen and marks it', async ({ page }) => {
      await openBook(page, id);
      const { matches } = await find(page, NAME);
      // The last one is in a paragraph longer than a page; the third in the chapter already shown.
      for (const match of [...matches, matches[0]]) {
        await showMatch(page, match);
        expect(await mark(page)).toEqual({ text: NAME, onScreen: true });
      }
    });

    test('returns to the page left', async ({ page }) => {
      await openBook(page, id);
      await turnPages(page, 2);
      await page.waitForTimeout(600);
      const before = await screenText(page);

      const { matches } = await find(page, NAME);
      await showMatch(page, matches[3]);
      await turnPages(page, 1);
      await showMatch(page, matches[1]);
      expect(await screenText(page)).not.toEqual(before);

      await endSearch(page);
      expect(await screenText(page)).toEqual(before);
      expect((await mark(page)).text).toBe('');
    });

    test('returns from another page of the same chapter', async ({ page }) => {
      await openBook(page, id);
      const before = await screenText(page);
      const { matches } = await find(page, NAME);
      await showMatch(page, matches[0]);
      await endSearch(page);
      expect(await screenText(page)).toEqual(before);
    });

    test('returns to the same text after a resize', async ({ page }) => {
      await openBook(page, id, TARGET);
      const { matches } = await find(page, NAME);
      await showMatch(page, matches[0]);
      await page.setViewportSize({ width: 1000, height: 800 });
      await page.waitForTimeout(800);
      await endSearch(page);
      expect((await charBox(page, '目標の言葉', 0))?.onScreen).toBe(true);
    });

    test('never saves the bookmark during a search', async ({ page }) => {
      await openBook(page, id);
      await turnPages(page, 2);
      await page.keyboard.press('KeyB');
      await expect.poll(() => bookmarkCount(page, id)).toBeGreaterThan(0);
      await page.waitForTimeout(AUTO_SAVE);
      const before = JSON.stringify(await readBookmark(page, id));

      const { matches } = await find(page, NAME);
      await showMatch(page, matches[2]);
      await turnPages(page, 2);
      await page.keyboard.press('KeyB');
      await page.waitForTimeout(AUTO_SAVE);
      expect(JSON.stringify(await readBookmark(page, id))).toBe(before);

      await endSearch(page);
      await page.waitForTimeout(AUTO_SAVE);
      expect(JSON.stringify(await readBookmark(page, id))).toBe(before);
    });

    test('does not lose a save already due', async ({ page }) => {
      await openBook(page, id);
      expect(await bookmarkCount(page, id)).toBe(0);
      const { matches } = await find(page, NAME);
      await turnPages(page, 2);
      await page.waitForTimeout(600);
      await showMatch(page, matches[3]);

      const saved = await bookmarkCount(page, id);
      expect(saved).toBeGreaterThan(0);
      expect(saved).toBeLessThan(chapter1Count);
    });

    test('saves again after the search', async ({ page }) => {
      await openBook(page, id);
      const { matches } = await find(page, NAME);
      await showMatch(page, matches[3]);
      await endSearch(page);
      expect(await bookmarkCount(page, id)).toBe(0);

      await turnPages(page, 2);
      await expect.poll(() => bookmarkCount(page, id), { timeout: 8000 }).toBeGreaterThan(0);
      expect(await bookmarkCount(page, id)).toBeLessThan(chapter1Count);
    });

    test('still never saves with peek', async ({ page }) => {
      await openBook(page, id, TARGET);
      const { matches } = await find(page, NAME);
      await turnPages(page, 1);
      await showMatch(page, matches[0]);
      await endSearch(page);
      await turnPages(page, 1);
      await page.waitForTimeout(AUTO_SAVE);
      expect(await readBookmark(page, id)).toBeNull();
    });

    test('looking a word up keeps the mark', async ({ page }) => {
      await openBook(page, id);
      const { matches } = await find(page, NAME);
      await showMatch(page, matches[1]);
      await tapCharacter(page, 'と言った', 0);
      await page.evaluate(async () => {
        await window.ttuHost!.highlight({ start: 0, length: 2 });
        await window.ttuHost!.clearSelection({});
      });
      expect((await mark(page)).text).toBe(NAME);
    });

    test('a new search still folds what is after the page left', async ({ page }) => {
      await openBook(page, id);
      await showMatch(page, (await find(page, NAME)).matches[3]);
      expect((await find(page, NAME)).matches.every((m) => m.isLater)).toBe(true);
    });
  });
}

test.describe('search (chapters laid out one at a time)', () => {
  test.beforeEach(async ({ page }) => {
    await installRecordingHost(page);
    await setViewMode(page, 'paginated');
  });

  for (const delay of [0, 50, 150, 300]) {
    test(`shows a match ${delay} ms after a turn into another chapter`, async ({ page }) => {
      const id = await ensureFixtureBook(page);
      await openBook(page, id);
      const before = await screenText(page);
      const { matches } = await find(page, NAME);
      await showMatch(page, matches[0]);

      const isLastPage = () =>
        page.evaluate(() => {
          const { scrollTop, clientHeight, scrollHeight } =
            document.querySelector('.book-content')!;
          return scrollTop + 2 * clientHeight > scrollHeight;
        });
      while (!(await isLastPage())) {
        await turnPages(page, 1);
      }

      const session = await page.context().newCDPSession(page);
      await session.send('Emulation.setCPUThrottlingRate', { rate: 6 });
      await page.evaluate(
        async ([locator, delay]) => {
          window.ttuHost!.nextPage({});
          await new Promise((resolve) => setTimeout(resolve, delay));
          await window.ttuHost!.showMatch({ locator });
        },
        [matches[0].locator, delay] as const
      );
      expect(await mark(page)).toEqual({ text: NAME, onScreen: true });

      await endSearch(page);
      expect(await screenText(page)).toEqual(before);
    });
  }

  test('goes between two chapters that are the same', async ({ page }) => {
    const twins = await buildTinyEpub('<dc:title>双子の本</dc:title>', '田中です。');
    await page.route('**/twins.epub', (route) => route.fulfill({ body: twins }));
    await page.goto('/host.html');
    await page.waitForFunction(() => !!window.ttuHost?.listBooks);
    const id = await page.evaluate(async () => {
      await window.ttuHost!.importBooks({ urls: ['/twins.epub'] });
      const books = (await window.ttuHost!.listBooks({})) as { id: number; title: string }[];
      return books.find((book) => book.title === '双子の本')!.id;
    });

    await openBook(page, id);
    const { matches } = await find(page, NAME);
    expect(matches.map((match) => match.locator.section)).toEqual([0, 1]);
    for (const match of [...matches, matches[0]]) {
      await showMatch(page, match);
      expect(await mark(page)).toEqual({ text: NAME, onScreen: true });
    }
    await endSearch(page);
    expect((await mark(page)).text).toBe('');
  });
});

test.describe('search (horizontal text in two columns)', () => {
  for (const viewMode of VIEW_MODES) {
    test(`shows each match and returns, from any page (${viewMode})`, async ({ page }) => {
      await page.setViewportSize({ width: 1600, height: 700 });
      await installRecordingHost(page);
      await setViewMode(page, viewMode);
      await page.addInitScript(() => window.localStorage.setItem('writingMode', 'horizontal-tb'));
      const id = await ensureFixtureBook(page);
      await openBook(page, id);
      const { matches } = await find(page, NAME);

      // The fourth page, the last of its chapter, has a single column: ttu shifts it.
      for (let turn = 0; turn < 5; turn += 1) {
        const before = await screenText(page);
        for (const match of [matches[0], matches[3], matches[1]]) {
          await showMatch(page, match);
          expect(await mark(page)).toEqual({ text: NAME, onScreen: true });
        }

        await turnPages(page, 1);
        await page.waitForTimeout(600);
        expect((await mark(page)).onScreen, `next page, after ${turn} turns`).toBe(false);
        await page.evaluate(() => window.ttuHost!.prevPage({}));
        await page.waitForTimeout(600);
        expect((await mark(page)).onScreen, `back, after ${turn} turns`).toBe(true);

        await endSearch(page);
        expect(await screenText(page), `return, after ${turn} turns`).toEqual(before);
        await turnPages(page, 1);
        await page.waitForTimeout(600);
      }
    });
  }
});
