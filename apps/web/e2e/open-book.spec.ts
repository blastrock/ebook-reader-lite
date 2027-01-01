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

for (const viewMode of VIEW_MODES) {
  test(`turning a page while another book opens changes neither bookmark (${viewMode})`, async ({
    page
  }) => {
    await installRecordingHost(page);
    await setViewMode(page, viewMode);
    await page.addInitScript(() => localStorage.setItem('autoBookmarkTime', '1'));
    const id = await ensureFixtureBook(page);
    const otherId = await ensureBook(page, LONG_BOOK, LONG_TITLE);
    // Its bookmark, and that of the page after it.
    const places: { bookmark: unknown; text: string }[] = [];
    const count = async () =>
      ((await readBookmark(page, otherId)) as { exploredCharCount: number } | null)
        ?.exploredCharCount;
    await openBook(page, otherId);
    await turnPages(page, 12);
    for (let i = 0; i < 2; i += 1) {
      await page.waitForTimeout(600);
      const before = await count();
      await page.keyboard.press('b');
      await expect.poll(count).not.toBe(before);
      places.push({ bookmark: await count(), text: await pageText(page) });
      await turnPages(page, 1);
    }
    const putBack = (exploredCharCount: unknown) =>
      page.evaluate(
        async ([dataId, exploredCharCount]) => {
          const db = await new Promise<IDBDatabase>((resolve) => {
            const request = indexedDB.open('books');
            request.onsuccess = () => resolve(request.result);
          });
          const store = db.transaction('bookmark', 'readwrite').objectStore('bookmark');
          await new Promise((resolve) => {
            store.put({
              dataId,
              exploredCharCount,
              progress: 0,
              lastBookmarkModified: 1
            }).onsuccess = resolve;
          });
          db.close();
        },
        [otherId, exploredCharCount] as const
      );

    for (const delay of [0, 30, 100]) {
      await openHost(page);
      await putBack(places[0].bookmark);
      await page.evaluate((id) => window.ttuHost!.prepareReader({ id }), id);
      await page.evaluate(
        async ([otherId, delay]) => {
          const opening = window.ttuHost!.openBook({ id: otherId });
          await new Promise((resolve) => setTimeout(resolve, delay));
          void window.ttuHost!.nextPage({});
          await opening;
        },
        [otherId, delay] as const
      );
      await page.waitForTimeout(1500);

      expect(await readBookmark(page, id)).toBeNull();
      // The turn went to the book asked for, or nowhere.
      if (viewMode === 'paginated') {
        expect(places).toContainEqual({ bookmark: await count(), text: await pageText(page) });
      } else {
        // Not to the start of the book left, much before.
        expect(await count()).toBeGreaterThanOrEqual(places[0].bookmark as number);
      }
    }
  });
}

test('the book left is not shown while another one opens', async ({ page }) => {
  await installRecordingHost(page);
  const id = await ensureFixtureBook(page);
  const otherId = await ensureBook(page, LONG_BOOK, LONG_TITLE);
  await openHost(page);
  await page.evaluate((id) => window.ttuHost!.prepareReader({ id }), id);

  const seen = await page.evaluate(async (otherId) => {
    const seen = new Set<string>();
    const opening = window.ttuHost!.openBook({ id: otherId });
    let isOpen = false;
    void (opening as Promise<void>).then(() => (isOpen = true));
    while (!isOpen) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (window.location.search === `?id=${otherId}`) {
        const isHidden = !!document.querySelector('.text-7xl');
        const isLeft = /第1章/.test(document.querySelector('.book-content')?.textContent ?? '');
        seen.add(isHidden ? 'spinner' : isLeft ? 'book left' : 'other');
      }
    }
    return [...seen];
  }, otherId);

  expect(seen).toContain('spinner');
  expect(seen).not.toContain('book left');
});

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
