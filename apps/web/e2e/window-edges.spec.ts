/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { expect, test, type Page } from '@playwright/test';
import { LONG_BOOK, LONG_TITLE } from './fixture-book';
import {
  ensureBook,
  installRecordingHost,
  openBook,
  pageText,
  setViewMode,
  turnPages,
  type TapEvent
} from './helpers';
import { LONG_PARAGRAPH_LENGTH } from './long-chapter';

/** Words looked up where only a part of the chapter is displayed. */

const LOOKUP = 'ttu-host-lookup';

/** Taps the first character of the page. */
function tapFirst(page: Page) {
  return page.evaluate(async () => {
    const box = document.querySelector('.book-content')!.getBoundingClientRect();
    const [clientX, clientY] = [box.right - 30, box.top + 12];
    window.__hostEvents.length = 0;
    document
      .elementFromPoint(clientX, clientY)!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, clientX, clientY }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    return window.__hostEvents.find((event) => event.type === 'tap');
  }) as Promise<TapEvent | undefined>;
}

function highlighted(page: Page) {
  return page.evaluate((name) => {
    const ranges = [...(CSS.highlights.get(name) ?? [])] as Range[];
    return ranges
      .map((range) => (range.startContainer.isConnected ? range.toString() : ''))
      .join('');
  }, LOOKUP);
}

const isInLongParagraph = (text: string) =>
  /^[いろはにほへとちりぬるを、わかよたれそつねならむ。]+$/.test(text);

/**
 * Opens the long book inside its long paragraph, freshly loaded there, far enough for nothing before
 * the paragraph to be displayed.
 */
async function openInLongParagraph(page: Page, id: number) {
  await openBook(page, id, 0);
  for (let i = 0; i < 60 && !isInLongParagraph(await pageText(page)); i += 1) {
    await turnPages(page, 1);
  }
  await turnPages(page, 3);
  const { position } = (await tapFirst(page))!;
  await openBook(page, id, position);
}

let id: number;

test.beforeEach(async ({ page }) => {
  await installRecordingHost(page);
  await setViewMode(page, 'paginated');
  await page.addInitScript(() => localStorage.setItem('fontSize', '30'));
  id = await ensureBook(page, LONG_BOOK, LONG_TITLE);
});

test('a tap gives the whole paragraph, though its start is not displayed', async ({ page }) => {
  await openInLongParagraph(page, id);
  const [first] = await pageText(page);

  const tap = (await tapFirst(page))!;

  expect(tap.text.length).toBe(LONG_PARAGRAPH_LENGTH);
  expect(tap.text[tap.offset]).toBe(first);
  expect(tap.offset).toBeGreaterThan(400);
});

test('a highlight survives turns and back', async ({ page }) => {
  await openInLongParagraph(page, id);
  const { text, offset } = (await tapFirst(page))!;
  const word = text.slice(offset, offset + 3);
  await page.evaluate((start) => window.ttuHost!.highlight({ start, length: 3 }), offset);
  expect(await highlighted(page)).toBe(word);

  await turnPages(page, 6);
  expect(await highlighted(page)).toBe('');
  await page.evaluate(async () => {
    for (let i = 0; i < 6; i += 1) await window.ttuHost!.prevPage({});
  });

  await expect.poll(() => highlighted(page)).toBe(word);
});

test('a highlight running past what is displayed marks the part that is', async ({ page }) => {
  await openInLongParagraph(page, id);
  await tapFirst(page);

  await page.evaluate(
    (length) => window.ttuHost!.highlight({ start: 0, length }),
    LONG_PARAGRAPH_LENGTH
  );

  const marked = await highlighted(page);
  expect(marked).toContain(await pageText(page));
});

test('getContext goes back before what is displayed', async ({ page }) => {
  await openInLongParagraph(page, id);
  const { text } = (await tapFirst(page))!;

  const context = (await page.evaluate(() =>
    window.ttuHost!.getContext({ paragraphs: 3 })
  )) as string[];

  expect(context.length).toBe(4);
  expect(context[3]).toBe(text);
  for (const paragraph of context.slice(0, 3)) {
    expect(paragraph).toMatch(/^\u3000.*。$/);
  }
});
