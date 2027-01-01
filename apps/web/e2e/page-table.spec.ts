/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { expect, test, type Page } from '@playwright/test';
import { exposeModule } from './bundle';
import { IMAGE_300_400, longChapter, oneBlockChapter } from './long-chapter';
import { LAYOUTS, measurePages, preparePages, strideOf, type PageLayout } from './whole-layout';

declare const sectionText: typeof import('../src/lib/components/book-reader/book-reader-paged/section-text');
declare const pageWindow: typeof import('../src/lib/components/book-reader/book-reader-paged/page-window');
declare const pageTable: typeof import('../src/lib/components/book-reader/book-reader-paged/page-table');

const MODULES = 'components/book-reader/book-reader-paged';
const VERTICAL = LAYOUTS['vertical text'];

async function prepare(page: Page, layout: PageLayout) {
  await preparePages(page, layout);
  await exposeModule(page, `${MODULES}/section-text.ts`, 'sectionText');
  await exposeModule(page, `${MODULES}/page-window.ts`, 'pageWindow');
  await exposeModule(page, `${MODULES}/page-table.ts`, 'pageTable');
}

/** The page starts of `chapter` laid out whole. */
async function wholeStarts(page: Page, chapter: string, layout: PageLayout) {
  await page.evaluate(async (html) => {
    document.getElementById('pages')!.innerHTML = html;
    await Promise.all([...document.images].map((image) => image.decode()));
  }, chapter);
  const starts = await measurePages(page, '#pages', {
    vertical: layout.vertical,
    stride: strideOf(layout)
  });
  return [0, ...starts.slice(1).map(({ offset }) => offset)];
}

/**
 * Builds the table of `chapter` piece by piece, through a saved copy after `saveAfter` pieces.
 * Gives the table after each piece.
 */
function build(page: Page, chapter: string, layout: PageLayout, saveAfter = Infinity) {
  return page.evaluate(
    async ([html, geometry, saveAfter]) => {
      const section = document.createElement('div');
      section.innerHTML = html;
      const pages = document.getElementById('pages')!;
      const text = new sectionText.SectionText(section);
      let table = new pageTable.PageTable(text.length);
      const steps: { starts: number[]; complete: boolean; last?: number; before?: number }[] = [];

      const measure = async (fragment: DocumentFragment) => {
        pages.replaceChildren(fragment);
        await Promise.all([...document.images].map((image) => image.decode()));
        return pageWindow.findPageStarts(pages, new sectionText.SectionText(pages), geometry);
      };

      while (!table.complete && steps.length < 500) {
        if (steps.length === saveAfter) {
          table = new pageTable.PageTable(text.length, table.save());
        }
        await pageTable.extendTable(table, text, measure);
        const { starts, complete } = table;
        steps.push({
          starts: [...starts],
          complete,
          last: table.pageAt(starts[starts.length - 1]),
          before: table.pageAt(starts[starts.length - 1] - 1)
        });
      }
      return steps;
    },
    [
      chapter,
      { vertical: layout.vertical, stride: strideOf(layout) },
      saveAfter === Infinity ? -1 : saveAfter
    ] as const
  );
}

for (const [name, layout] of Object.entries(LAYOUTS)) {
  test(`built piece by piece, the table is the whole chapter's: ${name}`, async ({ page }) => {
    const chapter = longChapter(IMAGE_300_400);
    await prepare(page, layout);
    const whole = await wholeStarts(page, chapter, layout);

    const steps = await build(page, chapter, layout);

    expect(steps.length).toBeGreaterThan(3);
    expect(steps.at(-1)!.starts).toEqual(whole);
    expect(steps.at(-1)!.complete).toBe(true);
  });
}

test('a saved table is continued', async ({ page }) => {
  const chapter = longChapter(IMAGE_300_400);
  await prepare(page, VERTICAL);

  const once = await build(page, chapter, VERTICAL);
  const twice = await build(page, chapter, VERTICAL, 3);

  expect(twice).toEqual(once);
});

test('a page whose end is not known is not given', async ({ page }) => {
  await prepare(page, VERTICAL);

  const [first, ...others] = await build(page, longChapter(IMAGE_300_400), VERTICAL);
  const done = others.at(-1)!;

  expect(first.complete).toBe(false);
  expect(first.last).toBeUndefined();
  expect(first.before).toBe(first.starts.length - 2);
  expect(done.last).toBe(done.starts.length - 1);
});

test('a chapter without text is one page', async ({ page }) => {
  await prepare(page, VERTICAL);

  for (const chapter of [`<p><img src="${IMAGE_300_400}"></p>`, '<div></div>', '']) {
    expect((await build(page, chapter, VERTICAL)).at(-1)).toMatchObject({
      starts: [0],
      complete: true
    });
  }
});

test('a chapter in one block', async ({ page }) => {
  await prepare(page, VERTICAL);

  for (const chapter of [
    oneBlockChapter(),
    `<p>${'いろはにほへと、ちりぬるを。'.repeat(1400)}</p>`
  ]) {
    const whole = await wholeStarts(page, chapter, VERTICAL);
    const steps = await build(page, chapter, VERTICAL);

    expect(steps.at(-1)!.starts).toEqual(whole);
    expect(steps.length).toBeGreaterThan(3);
  }
});

test('a piece measured while the table is corrected is dropped', async ({ page }) => {
  await prepare(page, VERTICAL);

  const starts = await page.evaluate(async () => {
    const section = document.createElement('div');
    section.innerHTML = `<p>${'いろは'.repeat(3000)}</p>`;
    const text = new sectionText.SectionText(section);
    const table = new pageTable.PageTable(text.length);
    table.append([100, 200, 300], text, false);

    await pageTable.extendTable(table, text, async () => {
      // The pages displayed meanwhile were others.
      table.correct(2, [150], text);
      return [0, 100, 200, 300];
    });
    return [...table.starts];
  });

  expect(starts).toEqual([0, 100, 150]);
});
