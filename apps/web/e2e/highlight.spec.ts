/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { expect, test, type Page } from '@playwright/test';
import {
  collectPageErrors,
  ensureFixtureBook,
  installRecordingHost,
  openBook,
  setViewMode,
  tapCharacter,
  VIEW_MODES
} from './helpers';

/** A position close before `背負う`, in chapter 2 (see positions.spec.ts). */
const NEARBY = 4167;

/** The text the reader highlights. */
function highlighted(page: Page) {
  return page.evaluate(() =>
    [...(CSS.highlights.get('ttu-host-lookup') ?? [])].map((range) => range.toString()).join('')
  );
}

/** The text selected in the page. */
function selected(page: Page) {
  return page.evaluate(() => window.getSelection()!.toString());
}

function command(page: Page, name: string, args: Record<string, unknown> = {}) {
  return page.evaluate(([command, commandArgs]) => window.ttuHost![command](commandArgs), [
    name,
    args
  ] as const);
}

/** Selects `needle` in the book, as a long press would. */
function select(page: Page, needle: string) {
  return page.evaluate((needle) => {
    const walker = document.createTreeWalker(
      document.querySelector('.book-content')!,
      NodeFilter.SHOW_TEXT
    );
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const at = (node as Text).data.indexOf(needle);
      if (at !== -1) {
        const range = new Range();
        range.setStart(node, at);
        range.setEnd(node, at + needle.length);
        window.getSelection()!.removeAllRanges();
        window.getSelection()!.addRange(range);
        return;
      }
    }
    throw new Error(`"${needle}" is not in the page`);
  }, needle);
}

/** Taps the `index`-th character of `背負う`. */
function tap(page: Page, index: number) {
  return tapCharacter(page, '背負', index);
}

// The app highlights the word it found under a tap. The word is not selected:
// Android keeps the taps made inside a selection for itself, so another
// character of the word could not be looked up.
for (const viewMode of VIEW_MODES) {
  test.describe(`highlight (${viewMode})`, () => {
    let errors: string[];
    let id: number;

    test.beforeEach(async ({ page }) => {
      errors = collectPageErrors(page);
      await installRecordingHost(page);
      await setViewMode(page, viewMode);
      id = await ensureFixtureBook(page);
      await openBook(page, id, NEARBY);
    });

    test.afterEach(() => {
      expect(errors).toEqual([]);
    });

    test('a tapped word is highlighted without its furigana, not selected', async ({ page }) => {
      const { offset } = await tap(page, 0);
      await command(page, 'highlight', { start: offset, length: 3 });

      expect(await highlighted(page)).toBe('背負う');
      expect(await selected(page)).toBe('');
    });

    test('another character of the highlighted word can be tapped', async ({ page }) => {
      const first = await tap(page, 0);
      await command(page, 'highlight', { start: first.offset, length: 3 });

      const second = await tap(page, 1);
      expect(second.offset).toBe(first.offset + 1);

      await command(page, 'highlight', { start: second.offset, length: 2 });
      expect(await highlighted(page)).toBe('負う');
    });

    test('clearSelection removes the highlight and the selection', async ({ page }) => {
      const { offset } = await tap(page, 0);
      await command(page, 'highlight', { start: offset, length: 3 });
      await select(page, '人がいた');
      expect(await highlighted(page)).toBe('背負う');

      await command(page, 'clearSelection');

      expect(await highlighted(page)).toBe('');
      expect(await selected(page)).toBe('');
    });

    test("the user's selection stands apart from the highlight", async ({ page }) => {
      const { offset } = await tap(page, 0);
      await command(page, 'highlight', { start: offset, length: 3 });
      await select(page, '人がいた');

      expect(await command(page, 'getSelectedText')).toBe('人がいた');
      expect(await highlighted(page)).toBe('背負う');
    });

    test("a highlight past the paragraph's end is clipped", async ({ page }) => {
      const { text, offset } = await tap(page, 0);
      await command(page, 'highlight', { start: offset, length: 10000 });

      expect(await highlighted(page)).toBe(text.slice(offset));
    });

    test('without the highlight API nothing is highlighted or selected', async ({ page }) => {
      await page.addInitScript(() =>
        Object.defineProperty(CSS, 'highlights', { value: undefined })
      );
      await openBook(page, id, NEARBY);

      const { offset } = await tap(page, 0);
      await command(page, 'highlight', { start: offset, length: 3 });
      expect(await selected(page)).toBe('');

      await command(page, 'clearSelection');
      expect(await selected(page)).toBe('');
    });
  });
}
