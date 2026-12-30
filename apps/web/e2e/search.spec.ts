/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { expect, test, type Page } from '@playwright/test';
import { CHAPTER_1, CHAPTER_2 } from './fixture-book';
import {
  charBox,
  collectPageErrors,
  ensureFixtureBook,
  installRecordingHost,
  openBook,
  setViewMode,
  ttuCount,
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

/** ttu's character count of the whole book. */
const bookCount = ['第1章', ...CHAPTER_1, '第2章', ...CHAPTER_2].reduce(
  (sum, p) => sum + ttuCount(p.replace(/<rt>.*?<\/rt>/g, '')),
  0
);

function find(page: Page, text: string, limit = 1000) {
  return page.evaluate(([text, limit]) => window.ttuHost!.find({ text, limit }), [
    text,
    limit
  ] as const) as Promise<Results>;
}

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
  });
}
