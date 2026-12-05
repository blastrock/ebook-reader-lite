/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { expect, test, type Page } from '@playwright/test';
import { buildHtmlz, buildTinyEpub, FIXTURE_BOOK, FIXTURE_TITLE } from './fixture-book';
import {
  collectPageErrors,
  ensureFixtureBook,
  installRecordingHost,
  openBook,
  readBookmark,
  turnPages
} from './helpers';

interface ImportResult {
  imported: string[];
  skipped: string[];
}

/** Serves `body` at `/gen/<name>`; returns the URL the app would send. */
async function serve(page: Page, name: string, body: Buffer | string) {
  const url = `/gen/${encodeURIComponent(name)}`;
  await page.route(url, (route) => route.fulfill({ body }));
  return url;
}

async function openHost(page: Page) {
  await page.goto('/host.html');
  await page.waitForFunction(() => !!window.ttuHost?.importBooks);
}

function importUrls(page: Page, urls: string[]) {
  return page.evaluate(
    (urls) => window.ttuHost!.importBooks({ urls }),
    urls
  ) as Promise<ImportResult>;
}

async function titleCount(page: Page, title: string) {
  const books = (await page.evaluate(() => window.ttuHost!.listBooks({}))) as {
    title: string;
  }[];
  return books.filter((book) => book.title === title).length;
}

/** Imports `url` twice: the first time it is imported, then skipped. */
async function expectRoundTrip(page: Page, url: string, title: string) {
  await openHost(page);
  expect(await importUrls(page, [url])).toEqual({ imported: [title], skipped: [] });
  expect(await importUrls(page, [url])).toEqual({ imported: [], skipped: [title] });
  expect(await titleCount(page, title)).toBe(1);
}

// The app imports a whole library again and again: books whose title is
// already stored are skipped, not replaced, and reported.
test.describe('import', () => {
  let errors: string[];

  test.beforeEach(async ({ page }) => {
    errors = collectPageErrors(page);
    await installRecordingHost(page);
  });

  test.afterEach(() => {
    expect(errors).toEqual([]);
  });

  test('skips a book already in the library and keeps its bookmark', async ({ page }) => {
    const id = await ensureFixtureBook(page);
    await openBook(page, id);
    await turnPages(page, 3);
    await page.keyboard.press('KeyB');
    await expect
      .poll(async () => {
        const bookmark = (await readBookmark(page, id)) as { exploredCharCount?: number };
        return bookmark?.exploredCharCount ?? 0;
      })
      .toBeGreaterThan(0);
    const bookmark = await readBookmark(page, id);

    await openHost(page);
    expect(await importUrls(page, [`/${FIXTURE_BOOK}`])).toEqual({
      imported: [],
      skipped: [FIXTURE_TITLE]
    });
    expect(await titleCount(page, FIXTURE_TITLE)).toBe(1);
    expect(await readBookmark(page, id)).toEqual(bookmark);
  });

  test('imports new books and skips known ones in the same batch', async ({ page }) => {
    await ensureFixtureBook(page);
    const fresh = await serve(
      page,
      'new.epub',
      await buildTinyEpub('<dc:title>新しい本</dc:title>')
    );

    expect(await importUrls(page, [`/${FIXTURE_BOOK}`, fresh])).toEqual({
      imported: ['新しい本'],
      skipped: [FIXTURE_TITLE]
    });
    expect(await titleCount(page, '新しい本')).toBe(1);
  });

  test('skips the later of two files with the same title', async ({ page }) => {
    const book = await buildTinyEpub('<dc:title>重複の本</dc:title>');
    const a = await serve(page, 'a.epub', book);
    const b = await serve(page, 'b.epub', book);

    await openHost(page);
    expect(await importUrls(page, [a, b])).toEqual({
      imported: ['重複の本'],
      skipped: ['重複の本']
    });
    expect(await titleCount(page, '重複の本')).toBe(1);
  });

  test('reads a title with attributes', async ({ page }) => {
    const url = await serve(
      page,
      'attributes.epub',
      await buildTinyEpub('<dc:title id="t" xml:lang="ja">属性の本</dc:title>')
    );
    await expectRoundTrip(page, url, '属性の本');
  });

  test('reads the first of several titles', async ({ page }) => {
    const url = await serve(
      page,
      'several.epub',
      await buildTinyEpub('<dc:title>第一</dc:title><dc:title>第二</dc:title>')
    );
    await expectRoundTrip(page, url, '第一');
  });

  test('falls back to the file name', async ({ page }) => {
    const url = await serve(page, '無題.epub', await buildTinyEpub(''));
    await expectRoundTrip(page, url, '無題.epub');
  });

  test('reads an HTMLZ title', async ({ page }) => {
    const url = await serve(page, 'book.htmlz', await buildHtmlz('HTMLZの本'));
    await expectRoundTrip(page, url, 'HTMLZの本');
  });

  test('reads a TXT title from its name', async ({ page }) => {
    const url = await serve(page, 'テキスト.txt', '本文です。');
    await expectRoundTrip(page, url, 'テキスト');
  });

  test('still fails on a damaged file', async ({ page }) => {
    const url = await serve(page, 'broken.epub', 'not a zip');

    await openHost(page);
    await expect(importUrls(page, [url])).rejects.toThrow();
  });

  // fast-xml-parser reads such a title as an object, which is no IndexedDB
  // key: that book fails, as before, and must not block the rest of the
  // library.
  test('imports the other books when a title is not a key', async ({ page }) => {
    const odd = await serve(page, 'odd.htmlz', await buildHtmlz('A<i>x</i>B'));
    const fresh = await serve(
      page,
      'fresh.epub',
      await buildTinyEpub('<dc:title>残りの本</dc:title>')
    );

    await openHost(page);
    await expect(importUrls(page, [odd, fresh])).rejects.toThrow();
    expect(await titleCount(page, '残りの本')).toBe(1);
  });
});
