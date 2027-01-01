/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { expect, test, type Page } from '@playwright/test';
import { ensureFixtureBook, installRecordingHost, openBook } from './helpers';

function lastBookOpen(page: Page, id: number) {
  return page.evaluate(async (id) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('books');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<unknown>((resolve, reject) => {
        const request = db.transaction('data').objectStore('data').get(id);
        request.onsuccess = () => resolve(request.result.lastBookOpen ?? null);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  }, id);
}

test.beforeEach(({ page }) => installRecordingHost(page));

test('opening a book does not write it again', async ({ page }) => {
  const id = await ensureFixtureBook(page);
  const before = await lastBookOpen(page, id);

  await openBook(page, id);

  expect(await lastBookOpen(page, id)).toEqual(before);
});

test('a missing book leaves the reader', async ({ page }) => {
  await page.goto('/b.html?id=999');

  await page.waitForFunction(
    () => window.__hostEvents.some((event) => event.type === 'exit'),
    null,
    {
      timeout: 5000
    }
  );
});
