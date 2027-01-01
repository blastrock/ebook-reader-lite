/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { expect, test, type Page } from '@playwright/test';
import { exposeModule } from './bundle';
import { LONG_BOOK, LONG_TITLE } from './fixture-book';
import { ensureBook, installRecordingHost, openBook, pageText, setViewMode } from './helpers';

declare const measureAhead: typeof import('../src/lib/components/book-reader/book-reader-paged/measure-ahead');

interface Kept {
  layout: string;
  section: number;
  pages: number;
  complete: boolean;
}

/** The page tables in the cache. Empty while there is no cache. */
function keptTables(page: Page) {
  return page.evaluate(async () => {
    const names = (await indexedDB.databases()).map(({ name }) => name);
    if (!names.includes('ttu-pages')) {
      return [];
    }
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('ttu-pages');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const ask = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve) => {
        request.onsuccess = () => resolve(request.result);
      });
    const store = db.transaction('tables').objectStore('tables');
    const [keys, values] = await Promise.all([ask(store.getAllKeys()), ask(store.getAll())]);
    db.close();
    return (keys as [number, string, number][]).map(([, layout, section], i) => ({
      layout,
      section,
      pages: values[i].starts.length,
      complete: values[i].complete
    }));
  }) as Promise<Kept[]>;
}

const complete = async (page: Page) =>
  (await keptTables(page))
    .filter((table) => table.complete)
    .map(({ section }) => section)
    .sort();

/** Pieces measured since the page was loaded. */
const measured = (page: Page) =>
  page.evaluate(() => performance.getEntriesByName('ttu-measure').length);

/** Times the style sheet and the characters of the book were worked out since the page was loaded. */
const prepared = (page: Page) =>
  page.evaluate(() => performance.getEntriesByName('ttu-prepare').length);

let id: number;

async function prepare(page: Page) {
  await installRecordingHost(page);
  await setViewMode(page, 'paginated');
  await page.addInitScript(() => {
    if (!localStorage.getItem('fontSize')) localStorage.setItem('fontSize', '30');
  });
  id = await ensureBook(page, LONG_BOOK, LONG_TITLE);
}

/** Opens the long chapter, and waits for it and its neighbours to be measured. */
async function openMeasured(page: Page) {
  await openBook(page, id, 3000);
  await expect.poll(() => complete(page), { timeout: 15000 }).toEqual([0, 1, 2]);
}

test('a chapter and its neighbours are measured in the background', async ({ page }) => {
  await prepare(page);
  await openBook(page, id, 3000);
  const first = (await keptTables(page)).filter((table) => table.complete);
  expect(first.length).toBeLessThan(3);

  await expect.poll(() => complete(page), { timeout: 15000 }).toEqual([0, 1, 2]);
});

test('a second opening measures nothing', async ({ page }) => {
  await prepare(page);
  await openMeasured(page);
  const text = await pageText(page);
  expect(await measured(page)).toBeGreaterThan(5);
  expect(await prepared(page)).toBe(1);

  await openBook(page, id, 3000);
  await page.waitForTimeout(1500);

  expect(await pageText(page)).toBe(text);
  expect(await measured(page)).toBe(0);
  expect(await prepared(page)).toBe(0);
});

test('another font size is measured, and the first one is not again', async ({ page }) => {
  await prepare(page);
  await openMeasured(page);

  await page.evaluate(() => localStorage.setItem('fontSize', '24'));
  await openBook(page, id, 3000);
  expect(await measured(page)).toBeGreaterThan(0);

  await page.evaluate(() => localStorage.setItem('fontSize', '30'));
  await openBook(page, id, 3000);
  expect(await measured(page)).toBe(0);
});

test('a table cut short is continued', async ({ page }) => {
  await prepare(page);
  await openMeasured(page);
  const whole = (await keptTables(page)).find(({ section }) => section === 1)!;
  const all = await measured(page);

  // As if the app had been closed in the middle.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('ttu-pages');
      request.onsuccess = () => resolve(request.result);
    });
    const store = db.transaction('tables', 'readwrite').objectStore('tables');
    await new Promise<void>((resolve) => {
      store.openCursor().onsuccess = ({ target }) => {
        const cursor = (target as IDBRequest<IDBCursorWithValue | null>).result;
        if (!cursor) {
          resolve();
          return;
        }
        if ((cursor.key as [number, string, number])[2] === 1) {
          const { starts, counts } = cursor.value;
          const length = starts.length - 12;
          cursor.update({
            starts: starts.slice(0, length),
            counts: counts.slice(0, length),
            complete: false
          });
        }
        cursor.continue();
      };
    });
    db.close();
  });
  await openBook(page, id, 3000);

  await expect.poll(() => complete(page), { timeout: 15000 }).toEqual([0, 1, 2]);
  expect((await keptTables(page)).find(({ section }) => section === 1)).toEqual(whole);
  expect(await measured(page)).toBeLessThan(all / 2);
});

test('turning faster than the measure skips nothing', async ({ page }) => {
  await prepare(page);
  await openMeasured(page);
  await openBook(page, id, 1);
  const slow: string[] = [];
  for (let i = 0; i < 31; i += 1) {
    slow.push(await pageText(page));
    await page.evaluate(() => window.ttuHost!.nextPage({}));
    await page.waitForTimeout(20);
  }

  await page.evaluate(() => indexedDB.deleteDatabase('ttu-pages'));
  await openBook(page, id, 1);
  await page.evaluate(() => {
    for (let i = 0; i < 30; i += 1) void window.ttuHost!.nextPage({});
  });

  await expect.poll(() => pageText(page)).toBe(slow[30]);
});

test('pages measured with another font than the one chosen are not kept', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'userfonts',
      JSON.stringify([{ name: 'Broken', path: '/userfonts/none.woff2', fileName: 'none.woff2' }])
    );
    localStorage.setItem('fontFamilyGroupOne', 'Broken');
  });
  await prepare(page);

  await openBook(page, id, 3000);
  await expect.poll(() => pageText(page)).not.toBe('');
  await page.waitForTimeout(2500);

  expect(await keptTables(page)).toEqual([]);
});

test('without a cache, the book opens', async ({ page }) => {
  await page.addInitScript(() => {
    const { open } = IDBFactory.prototype;
    IDBFactory.prototype.open = function (name, version) {
      if (name === 'ttu-pages') throw new Error('no database');
      return open.call(this, name, version);
    };
  });
  await prepare(page);

  await openBook(page, id, 3000);

  await expect.poll(() => pageText(page)).not.toBe('');
});

test('leaving while pages are measured keeps no table cut short as complete', async ({ page }) => {
  await page.addInitScript(() => {
    const { decode } = HTMLImageElement.prototype;
    HTMLImageElement.prototype.decode = async function () {
      const state = window as unknown as { __decoding: number };
      state.__decoding = (state.__decoding ?? 0) + 1;
      await new Promise((resolve) => setTimeout(resolve, 150));
      return decode.call(this);
    };
  });
  await prepare(page);

  // In the middle of the first pieces with images.
  for (const images of [1, 2, 3]) {
    await page.goto(`/b.html?id=${id}&peek=9000`);
    await page.waitForFunction(
      (images) => (window as unknown as { __decoding?: number }).__decoding! >= images,
      images,
      { polling: 10 }
    );
    await page.evaluate(() => {
      const link = document.createElement('a');
      link.href = '/settings';
      document.body.append(link);
      link.click();
    });
    await page.waitForURL('**/settings');
    await page.waitForTimeout(2500);
  }

  const cutShort = (await keptTables(page)).filter(
    ({ section, complete, pages }) => section === 1 && complete && pages < 30
  );
  expect(cutShort).toEqual([]);
});

test('an error while measuring does not stop it for good', async ({ page }) => {
  await exposeModule(
    page,
    'components/book-reader/book-reader-paged/measure-ahead.ts',
    'measureAhead'
  );

  const measured = await page.evaluate(async () => {
    const measured: number[] = [];
    let isBroken = true;
    const ahead = new measureAhead.MeasureAhead(3, async (section) => {
      if (isBroken) {
        isBroken = false;
        throw new Error('broken');
      }
      measured.push(section);
      return true;
    });
    ahead.setSection(1);
    await new Promise((resolve) => setTimeout(resolve, 2000));
    ahead.setSection(1);
    await new Promise((resolve) => setTimeout(resolve, 2500));
    ahead.destroy();
    return measured;
  });

  expect(measured).toEqual([1, 2, 0]);
});
