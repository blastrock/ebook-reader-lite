/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { expect, test, type Page } from '@playwright/test';
import { LONG_BOOK, LONG_TITLE } from './fixture-book';
import {
  ensureBook,
  ensureFixtureBook,
  installRecordingHost,
  openBook,
  pageText,
  readBookmark,
  setViewMode,
  tapCharacter,
  turnPages,
  VIEW_MODES
} from './helpers';

/** Opening a book in a page already loaded, as the app's preload does. */

declare global {
  interface Window {
    __kept?: boolean;
  }
}

/** A loaded `host.html`, told apart from any page loaded after it. */
async function openHost(page: Page) {
  await page.goto('/host.html');
  await page.waitForFunction(() => !!window.ttuHost?.openBook);
  await page.evaluate(() => {
    window.__kept = true;
  });
}

const isKept = (page: Page) => page.evaluate(() => !!window.__kept);

for (const viewMode of VIEW_MODES) {
  test.describe(`openBook (${viewMode})`, () => {
    let id: number;

    test.beforeEach(async ({ page }) => {
      await installRecordingHost(page);
      await setViewMode(page, viewMode);
      id = await ensureFixtureBook(page);
    });

    test('shows the book at its bookmark, in the same page', async ({ page }) => {
      await openBook(page, id);
      await turnPages(page, 3);
      await page.waitForTimeout(600);
      await page.keyboard.press('b');
      await expect.poll(() => readBookmark(page, id)).not.toBeNull();
      await openBook(page, id);
      const text = await pageText(page);

      for (const isPrepared of [false, true]) {
        await openHost(page);
        if (isPrepared) {
          await page.evaluate((id) => window.ttuHost!.prepareReader({ id }), id);
        }
        await page.evaluate((id) => window.ttuHost!.openBook({ id }), id);

        // At once: the command waits for the page.
        expect(await pageText(page)).toBe(text);
        expect(await isKept(page)).toBe(true);
      }
    });

    test('with peek, opens there and saves nothing', async ({ page }) => {
      await openBook(page, id, 2000);
      const text = await pageText(page);

      await openHost(page);
      await page.evaluate((id) => window.ttuHost!.openBook({ id, peek: 2000 }), id);
      expect(await pageText(page)).toBe(text);

      await turnPages(page, 2);
      await page.keyboard.press('b');
      await page.waitForTimeout(300);
      expect(await readBookmark(page, id)).toBeNull();
      expect(await isKept(page)).toBe(true);
    });

    test('a tap is sent as in a page loaded for the book', async ({ page }) => {
      await openBook(page, id);
      const { text, offset, position } = await tapCharacter(page, '漢字', 0);

      await openHost(page);
      await page.evaluate((id) => window.ttuHost!.openBook({ id }), id);

      expect(await tapCharacter(page, '漢字', 0)).toMatchObject({ text, offset, position });
      expect(await isKept(page)).toBe(true);
    });
  });
}

for (const viewMode of VIEW_MODES) {
  test.describe(`a prepared book (${viewMode})`, () => {
    let id: number;
    let otherId: number;

    test.beforeEach(async ({ page }) => {
      await installRecordingHost(page);
      await setViewMode(page, viewMode);
      id = await ensureFixtureBook(page);
      otherId = await ensureBook(page, LONG_BOOK, LONG_TITLE);
      await openHost(page);
      await page.evaluate((id) => window.ttuHost!.prepareReader({ id }), id);
    });

    test('is already open', async ({ page }) => {
      const text = await pageText(page);
      expect(text).toMatch(/^第1章/);
      await page.evaluate(() => {
        (document.querySelector('.book-content p') as HTMLElement).dataset.kept = '1';
      });

      await page.evaluate((id) => window.ttuHost!.openBook({ id }), id);

      expect(await pageText(page)).toBe(text);
      await expect(page.locator('.book-content [data-kept]')).toHaveCount(1);
    });

    test('opens at a peek position too, and then saves nothing', async ({ page }) => {
      await page.evaluate((id) => window.ttuHost!.openBook({ id, peek: 2000 }), id);

      expect(await pageText(page)).not.toMatch(/^第1章/);
      await turnPages(page, 2);
      await page.keyboard.press('b');
      await page.waitForTimeout(300);
      expect(await readBookmark(page, id)).toBeNull();
    });

    test('gives way to another one, whose bookmark is its own', async ({ page }) => {
      const title = () => page.title();
      const before = await title();

      await page.evaluate((id) => window.ttuHost!.openBook({ id }), otherId);

      expect(await pageText(page)).toMatch(/^▣/);
      expect(await title()).not.toBe(before);
      await turnPages(page, 4);
      await page.waitForTimeout(600);
      await page.keyboard.press('b');
      await expect.poll(() => readBookmark(page, otherId)).not.toBeNull();
      expect(await readBookmark(page, id)).toBeNull();
      expect(await isKept(page)).toBe(true);
    });
  });
}

test('without a book to prepare, the reader opens any', async ({ page }) => {
  await installRecordingHost(page);
  const id = await ensureFixtureBook(page);

  for (const prepared of [{}, { id: 999 }]) {
    await openHost(page);
    await page.evaluate((args) => window.ttuHost!.prepareReader(args), prepared);
    await page.evaluate((id) => window.ttuHost!.openBook({ id }), id);

    expect(await pageText(page)).toMatch(/^第1章/);
  }
});

test('a book that is not there is refused', async ({ page }) => {
  await installRecordingHost(page);
  await openHost(page);

  const message = await page.evaluate(() =>
    Promise.resolve(window.ttuHost!.openBook({ id: 999 })).then(
      () => '',
      (error: Error) => error.message
    )
  );

  expect(message).toBe('openBook: no book 999');
});
