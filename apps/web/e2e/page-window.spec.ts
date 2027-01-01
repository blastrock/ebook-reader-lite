/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { expect, test, type Page } from '@playwright/test';
import type * as PageWindowModule from '../src/lib/components/book-reader/book-reader-paged/page-window';
import { exposeModule } from './bundle';
import { IMAGE_300_400, longChapter, oneBlockChapter } from './long-chapter';
import { LAYOUTS, measurePages, preparePages, strideOf, type PageLayout } from './whole-layout';

declare const pageWindow: typeof PageWindowModule;
declare const sectionText: typeof import('../src/lib/components/book-reader/book-reader-paged/section-text');

const MODULES = 'components/book-reader/book-reader-paged';

/** Lays out the whole chapter, then windows of it, and compares their pages. */
async function compareWindows(page: Page, chapter: string, layout: PageLayout) {
  const geometry = { vertical: layout.vertical, stride: strideOf(layout) };

  await preparePages(page, layout);
  await exposeModule(page, `${MODULES}/section-text.ts`, 'sectionText');
  await exposeModule(page, `${MODULES}/page-window.ts`, 'pageWindow');
  await page.evaluate(async (html) => {
    document.getElementById('pages')!.innerHTML = html;
    await Promise.all([...document.images].map((image) => image.decode()));
  }, chapter);

  const whole = await measurePages(page, '#pages', geometry);
  expect(whole.length).toBeGreaterThan(20);

  for (let first = 0; first < whole.length - 1; first += 5) {
    const from = first === 0 ? 0 : whole[first].offset;
    // Five pages and a spare one.
    const to = whole[first + 6]?.offset ?? Infinity;

    const found = await page.evaluate(
      async ([html, from, to, geometry]) => {
        const section = document.createElement('div');
        section.innerHTML = html;
        const pages = document.getElementById('pages')!;
        const text = new sectionText.SectionText(section);
        pages.replaceChildren(pageWindow.cutWindow(text, from, Math.min(to, text.length)));
        await Promise.all([...document.images].map((image) => image.decode()));
        return pageWindow.findPageStarts(pages, new sectionText.SectionText(pages), geometry);
      },
      [chapter, from, to, geometry] as const
    );
    const laidOut = await measurePages(page, '#pages', geometry);
    const expected = whole.slice(first, first + 5);

    expect(
      laidOut.slice(0, 5).map((start) => ({ ...start, offset: start.offset + from })),
      `pages from ${first}`
    ).toEqual(expected);
    expect(
      found.slice(1, 5).map((offset) => offset + from),
      `page starts found from ${first}`
    ).toEqual(expected.slice(1).map(({ offset }) => offset));
    expect(found[0]).toBe(0);
  }
}

for (const [name, layout] of Object.entries(LAYOUTS)) {
  test(`pages from any start are the whole chapter's: ${name}`, async ({ page }) => {
    await compareWindows(page, longChapter(IMAGE_300_400), layout);
  });
}

test("pages of a chapter in one block are the whole chapter's", async ({ page }) => {
  await compareWindows(page, oneBlockChapter(), LAYOUTS['vertical text']);
});

test('a page with nothing to read starts where the next one does', async ({ page }) => {
  await preparePages(page, LAYOUTS['horizontal text']);
  await exposeModule(page, `${MODULES}/section-text.ts`, 'sectionText');
  await exposeModule(page, `${MODULES}/page-window.ts`, 'pageWindow');

  const starts = await page.evaluate(
    (geometry) => {
      const pages = document.getElementById('pages')!;
      pages.innerHTML = '<p>一</p><div style="height: 2500px"></div><p>二</p>';
      return pageWindow.findPageStarts(pages, new sectionText.SectionText(pages), geometry);
    },
    { vertical: false, stride: strideOf(LAYOUTS['horizontal text']) }
  );

  expect(starts).toEqual([0, 1, 1]);
});
