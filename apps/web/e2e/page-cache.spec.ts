/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { expect, test, type Page } from '@playwright/test';
import type { ReaderStyle } from '../src/lib/components/book-reader/reader-style';
import { exposeModule } from './bundle';
import { ensureFixtureBook, installRecordingHost } from './helpers';

declare const pageCache: typeof import('../src/lib/components/book-reader/book-reader-paged/page-cache');

const STYLE = {
  verticalMode: true,
  fontFeatureSettings: '',
  verticalTextOrientation: 'mixed',
  prioritizeReaderStyles: false,
  enableTextJustification: false,
  enableTextWrapPretty: false,
  fontFamilyGroupOne: 'Serif',
  fontFamilyGroupTwo: 'Sans-Serif',
  fontWeight: null,
  fontSize: 30,
  lineHeight: 1.65,
  textIndentation: 0,
  textMarginMode: 'auto',
  textMarginValue: 0,
  hideFurigana: false,
  furiganaStyle: 'partial',
  hideSpoilerImage: false,
  secondDimensionMaxValue: 0,
  firstDimensionMargin: 0,
  avoidPageBreak: false,
  pageColumns: 0
} as ReaderStyle;

async function expose(page: Page) {
  await exposeModule(page, 'components/book-reader/book-reader-paged/page-cache.ts', 'pageCache');
}

test.beforeEach(async ({ page }) => {
  await installRecordingHost(page);
  await page.goto('/host.html');
  await expose(page);
});

/** Saves `start` as the only page of each `[book, layout, section]`, then gives those found. */
function saveAndLoad(
  page: Page,
  saved: [number, string, number][],
  asked: [number, string, number][]
) {
  return page.evaluate(
    async ([saved, asked]) => {
      const { pageCache: cache } = pageCache;
      for (const [i, [book, layout, section]] of saved.entries()) {
        await cache.save(book, layout, section, {
          starts: Uint32Array.of(0, i),
          counts: Uint32Array.of(0, i),
          complete: true
        });
        // Used at different times.
        await new Promise((resolve) => setTimeout(resolve, 2));
      }
      const found = [];
      for (const [book, layout, section] of asked) {
        found.push((await cache.load(book, layout, section))?.starts[1]);
      }
      return found;
    },
    [saved, asked] as const
  );
}

test('gives back a saved table, for its own layout and section only', async ({ page }) => {
  const table = await page.evaluate(async () => {
    const { pageCache: cache } = pageCache;
    await cache.save(1, 'a', 0, {
      starts: Uint32Array.of(0, 400, 812),
      counts: Uint32Array.of(0, 380, 770),
      complete: false
    });
    const { starts, counts, complete } = (await cache.load(1, 'a', 0))!;
    return { starts: [...starts], counts: [...counts], complete };
  });

  expect(table).toEqual({ starts: [0, 400, 812], counts: [0, 380, 770], complete: false });
  expect(
    await saveAndLoad(
      page,
      [],
      [
        [1, 'b', 0],
        [1, 'a', 1],
        [2, 'a', 0]
      ]
    )
  ).toEqual([undefined, undefined, undefined]);
});

test('keeps the four layouts of a book used last', async ({ page }) => {
  await saveAndLoad(
    page,
    ['a', 'b', 'c', 'd'].map((layout) => [1, layout, 0]),
    // Used again: b is now the oldest.
    [[1, 'a', 0]]
  );

  expect(
    await saveAndLoad(
      page,
      [
        [2, 'x', 0],
        [1, 'e', 0]
      ],
      [...'abcde'].map((layout) => [1, layout, 0])
    )
  ).toEqual([0, undefined, 2, 3, 1]);
  expect(await saveAndLoad(page, [], [[2, 'x', 0]])).toEqual([0]);
});

test('deleting a book leaves the others', async ({ page }) => {
  await saveAndLoad(
    page,
    [
      [1, 'a', 0],
      [1, 'b', 3],
      [2, 'a', 0]
    ],
    []
  );
  await page.evaluate(() => pageCache.pageCache.deleteBook(1));

  expect(
    await saveAndLoad(
      page,
      [],
      [
        [1, 'a', 0],
        [1, 'b', 3],
        [2, 'a', 0]
      ]
    )
  ).toEqual([undefined, undefined, 2]);
});

test('the deleteBook command forgets the pages of the book', async ({ page }) => {
  const id = await ensureFixtureBook(page);
  await expose(page);
  await saveAndLoad(page, [[id, 'a', 0]], []);

  await page.evaluate((id) => window.ttuHost!.deleteBook({ id }), id);

  expect(await saveAndLoad(page, [], [[id, 'a', 0]])).toEqual([undefined]);
});

test('without IndexedDB nothing throws', async ({ page }) => {
  await page.evaluate(() => {
    IDBFactory.prototype.open = () => {
      throw new Error('no database');
    };
  });

  expect(await saveAndLoad(page, [[1, 'a', 0]], [[1, 'a', 0]])).toEqual([undefined]);
  await page.evaluate(() => pageCache.pageCache.deleteBook(1));
});

test('the layout depends on the size and on each value of the style', async ({ page }) => {
  const [keys, again] = await page.evaluate((style) => {
    const { layoutKey } = pageCache;
    const changed = Object.entries(style).map(([name, value]) =>
      layoutKey({ ...style, [name]: typeof value === 'boolean' ? !value : `${value}1` }, 700, 900)
    );
    return [
      [
        layoutKey(style, 700, 900),
        layoutKey(style, 701, 900),
        layoutKey(style, 700, 901),
        ...changed
      ],
      layoutKey({ ...style }, 700, 900)
    ];
  }, STYLE);

  expect(new Set(keys).size).toBe(3 + Object.keys(STYLE).length);
  expect(again).toBe(keys[0]);
});

test('keeps what was prepared from a book, until the book changes', async ({ page }) => {
  const found = await page.evaluate(async () => {
    const { pageCache: cache } = pageCache;
    await cache.saveBook(1, 1000, { styleSheet: 'p {}', counts: [3, 5] });
    const same = await cache.loadBook(1, 1000);
    const changed = await cache.loadBook(1, 2000);
    const other = await cache.loadBook(2, 1000);
    await cache.deleteBook(1);
    return [same, changed, other, await cache.loadBook(1, 1000)];
  });

  expect(found).toEqual([{ styleSheet: 'p {}', counts: [3, 5] }, undefined, undefined, undefined]);
});
