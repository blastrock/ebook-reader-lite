/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { expect, test, type Page } from '@playwright/test';
import { exposeModule } from './bundle';
import { LONG_BOOK, LONG_TITLE } from './fixture-book';
import {
  collectPageErrors,
  ensureBook,
  installRecordingHost,
  openBook,
  pageText,
  readBookmark,
  setViewMode,
  ttuCount
} from './helpers';
import { LONG_PARAGRAPH_LENGTH } from './long-chapter';

declare const format: typeof import('../src/lib/functions/book-data-loader/format-book-data-html');

const WRITING_MODES = ['vertical-rl', 'horizontal-tb'] as const;

/** The image alone, then the long chapter. */
const LONG_CHAPTER = 1;

function setSettings(page: Page, settings: Record<string, string>) {
  return page.addInitScript((settings) => {
    // Once: a test may change them afterwards.
    if (!sessionStorage.getItem('settings')) {
      sessionStorage.setItem('settings', 'set');
      Object.assign(localStorage, settings);
    }
  }, settings);
}

function turn(page: Page, command: 'nextPage' | 'prevPage') {
  return page.evaluate(async (command) => {
    await window.ttuHost![command]({});
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, command);
}

/** The text of each page of the long chapter laid out whole, in a copy of the reader's element. */
async function wholePages(page: Page, id: number) {
  await exposeModule(page, 'functions/book-data-loader/format-book-data-html.ts', 'format');

  return page.evaluate(
    async ([id, section]) => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const request = indexedDB.open('books');
        request.onsuccess = () => resolve(request.result);
      });
      const book = await new Promise<Parameters<typeof format.default>[0]>((resolve) => {
        const request = db.transaction('data').objectStore('data').get(id);
        request.onsuccess = () => resolve(request.result);
      });
      db.close();

      const content = await new Promise<Element>((resolve) => {
        format.default(book, true, 'all' as never).subscribe(resolve);
      });
      const copy = document.querySelector('.book-content')!.cloneNode(true) as HTMLElement;
      const pages = copy.firstElementChild as HTMLElement;
      pages.removeAttribute('style');
      pages.innerHTML = content.children[section].innerHTML;
      document.querySelector('.book-content')!.parentElement!.append(copy);
      await Promise.all([...copy.querySelectorAll('img')].map((image) => image.decode()));

      const style = getComputedStyle(copy);
      const vertical = style.writingMode === 'vertical-rl';
      const size = style.getPropertyValue(
        vertical ? '--book-content-child-height' : '--book-content-child-width'
      );
      const stride = parseFloat(size) + 40;
      const origin = pages.getBoundingClientRect();
      const texts: string[] = [];
      const range = document.createRange();
      const add = (rect: DOMRect | undefined, character: string) => {
        if (!rect) return;
        const at = vertical
          ? (rect.top + rect.bottom) / 2 - origin.top
          : (rect.left + rect.right) / 2 - origin.left;
        const index = Math.floor(at / stride);
        texts[index] = (texts[index] ?? '') + character;
      };
      const walker = document.createTreeWalker(
        pages,
        NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT
      );

      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node instanceof HTMLImageElement) {
          add(node.getBoundingClientRect(), '▣');
        } else if (node instanceof Text && !node.parentElement!.closest('rt, rp')) {
          for (let i = 0; i < node.length; i += 1) {
            range.setStart(node, i);
            range.setEnd(node, i + 1);
            if (node.data[i].trim()) add(range.getClientRects()[0], node.data[i]);
          }
        }
      }
      copy.remove();
      return Array.from(texts, (text) => text ?? '');
    },
    [id, LONG_CHAPTER] as const
  );
}

/** The warnings of pages found to start elsewhere than measured: none is expected. */
function collectMovedPages(page: Page) {
  const warnings: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('have moved')) {
      warnings.push(message.text());
    }
  });
  return warnings;
}

async function open(page: Page, settings: Record<string, string> = {}, peek?: number) {
  await installRecordingHost(page);
  await setViewMode(page, 'paginated');
  await setSettings(page, { fontSize: '30', ...settings });
  const id = await ensureBook(page, LONG_BOOK, LONG_TITLE);
  await openBook(page, id, peek);
  return id;
}

const SETTINGS: Record<string, Record<string, string>> = {
  'vertical text': { writingMode: 'vertical-rl' },
  'vertical text, justified, avoiding breaks': {
    writingMode: 'vertical-rl',
    enableTextJustification: '1',
    avoidPageBreak: '1'
  },
  'vertical text with margins': { writingMode: 'vertical-rl', firstDimensionMargin: '30' },
  'horizontal text': { writingMode: 'horizontal-tb' },
  'horizontal text in two columns, justified': {
    writingMode: 'horizontal-tb',
    pageColumns: '2',
    enableTextJustification: '1'
  },
  'horizontal text with margins': { writingMode: 'horizontal-tb', firstDimensionMargin: '30' }
};

for (const [name, settings] of Object.entries(SETTINGS)) {
  test(`the pages are those of the whole chapter, both ways: ${name}`, async ({ page }) => {
    const errors = collectPageErrors(page);
    const moved = collectMovedPages(page);
    const id = await open(page, settings, 0);
    const whole = await wholePages(page, id);
    expect(whole.length).toBeGreaterThan(15);

    await turn(page, 'nextPage');
    const forward: string[] = [];
    for (let i = 0; i < whole.length; i += 1) {
      forward.push(await pageText(page));
      await turn(page, 'nextPage');
    }
    expect(forward).toEqual(whole);

    const backward: string[] = [];
    for (let i = 0; i < whole.length; i += 1) {
      await turn(page, 'prevPage');
      backward.unshift(await pageText(page));
    }
    expect(backward).toEqual(whole);
    expect(errors).toEqual([]);
    expect(moved).toEqual([]);
  });
}

for (const writingMode of WRITING_MODES) {
  test.describe(`pages (${writingMode})`, () => {
    test('only a few pages are in the DOM', async ({ page }) => {
      await open(page, { writingMode }, 6000);

      const length = await page.evaluate(
        () => document.querySelector('.book-content')!.textContent!.length
      );
      expect(length).toBeGreaterThan(300);
      expect(length).toBeLessThan(6000);
    });

    test('a chapter without text opens and turns both ways', async ({ page }) => {
      await open(page, { writingMode });
      expect(await pageText(page)).toBe('▣');

      await turn(page, 'prevPage');
      expect(await pageText(page)).toBe('▣');
      await turn(page, 'nextPage');
      expect(await pageText(page)).toMatch(/^長い章/);
      await turn(page, 'prevPage');
      expect(await pageText(page)).toBe('▣');
    });

    test('before a chapter comes the last page of the one before', async ({ page }) => {
      const id = await open(page, { writingMode }, 1e6);
      const whole = await wholePages(page, id);
      // The last chapter is a page or two.
      for (let text = await pageText(page), i = 0; /^[^▣]*これは試験/.test(text) && i < 5; i += 1) {
        const left = text;
        await turn(page, 'prevPage');
        await expect.poll(() => pageText(page)).not.toBe(left);
        text = await pageText(page);
      }

      expect(await pageText(page)).toBe(whole.at(-1));
      await turn(page, 'nextPage');
      expect(await pageText(page)).toMatch(/^これは試験/);
    });

    test('a bookmark is the exact count before its page, and returns to it', async ({ page }) => {
      const id = await open(page, { writingMode });
      let before = '';
      for (let i = 0; i < 12; i += 1) {
        before += await pageText(page);
        await turn(page, 'nextPage');
      }
      const text = await pageText(page);
      await page.keyboard.press('b');
      await expect
        .poll(() => readBookmark(page, id))
        .toMatchObject({ exploredCharCount: ttuCount(before) });

      await openBook(page, id);
      expect(await pageText(page)).toBe(text);
    });

    test('turning the screen and back shows the same page', async ({ page }) => {
      await page.setViewportSize({ width: 749, height: 998 });
      await open(page, { writingMode }, 6000);
      const text = await pageText(page);

      await page.setViewportSize({ width: 998, height: 749 });
      await expect.poll(() => pageText(page)).not.toBe(text);
      expect(await pageText(page)).toContain(text.slice(0, 5));
      await page.setViewportSize({ width: 749, height: 998 });
      await expect.poll(() => pageText(page)).toBe(text);
    });
  });
}

test('no text is lost when the layout changes without the reader knowing', async ({ page }) => {
  const id = await open(page, {}, 0);
  const text = (await wholePages(page, id)).join('');
  for (let i = 0; i < 8; i += 1) await turn(page, 'nextPage');
  await page.addStyleTag({ content: '.book-content p { letter-spacing: 3px; }' });
  const moved = collectMovedPages(page);

  let read = '';
  for (let i = 0; i < 100; i += 1) {
    const before = await pageText(page);
    await turn(page, 'nextPage');
    await expect.poll(() => pageText(page)).not.toBe(before);
    const shown = await pageText(page);
    if (shown.startsWith('これは試験')) break;
    // The pages already displayed have moved under the reader: from the next ones on.
    read += i < 4 ? '' : shown;
  }

  expect(moved.length).toBeGreaterThan(0);
  expect(read.length).toBeGreaterThan(5000);
  console.log(
    'LOST',
    read.length,
    text.length,
    [...read].findIndex((c, k) => c !== text.slice(text.indexOf(read.slice(0, 60)))[k]),
    moved,
    read.slice(0, 80),
    '||',
    text.slice(-60),
    '||',
    read.slice(-60)
  );
  expect(text.endsWith(read)).toBe(true);
});

test('turns asked for at once all happen', async ({ page }) => {
  const id = await open(page, {}, 0);
  const whole = await wholePages(page, id);

  await page.evaluate(() => {
    for (let i = 0; i < 20; i += 1) void window.ttuHost!.nextPage({});
  });
  await expect.poll(() => pageText(page)).toBe(whole[19]);
});

test('a tap inside a paragraph longer than a page has its position', async ({ page }) => {
  await open(page, {}, 0);
  let counted = 0;
  let text = await pageText(page);
  // The first page whole inside the long paragraph, which repeats a few characters.
  const isInside = () => /^[いろはにほへとちりぬるを、わかよたれそつねならむ。]+$/.test(text);
  for (let i = 0; i < 100 && !isInside(); i += 1) {
    counted += ttuCount(text);
    await turn(page, 'nextPage');
    text = await pageText(page);
  }
  counted += ttuCount(text);
  await turn(page, 'nextPage');

  const tap = await page.evaluate(async () => {
    const box = document.querySelector('.book-content')!.getBoundingClientRect();
    const target = document.elementFromPoint(box.right - 30, box.top + 15)!;
    target.dispatchEvent(
      new MouseEvent('click', { bubbles: true, clientX: box.right - 30, clientY: box.top + 15 })
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    return window.__hostEvents.find((event) => event.type === 'tap');
  });

  expect(tap).toMatchObject({ position: counted });
  expect((tap!.text as string).length).toBe(LONG_PARAGRAPH_LENGTH);
});

test('a revealed image stays revealed', async ({ page }) => {
  await open(page, { hideSpoilerImage: '1', hideSpoilerImageMode: 'all' }, 0);
  const blurred = page.locator('.book-content [data-ttu-spoiler-img]');

  for (let i = 0; i < 40 && !(i > 0 && (await pageText(page)).includes('▣')); i += 1) {
    await turn(page, 'nextPage');
  }
  await page.evaluate(() => {
    const screen = document.querySelector('.book-content')!.getBoundingClientRect();
    const shown = [...document.querySelectorAll('.book-content [data-ttu-spoiler-img]')].find(
      (image) => {
        const box = image.getBoundingClientRect();
        return (
          box.left >= screen.left - 1 &&
          box.right <= screen.right + 1 &&
          box.top >= screen.top - 1 &&
          box.bottom <= screen.bottom + 1
        );
      }
    )!;
    (shown as HTMLElement).click();
  });
  const left = await blurred.count();

  for (let i = 0; i < 10; i += 1) await turn(page, 'nextPage');
  for (let i = 0; i < 10; i += 1) await turn(page, 'prevPage');

  expect(await pageText(page)).toContain('▣');
  expect(await page.locator('.book-content img.ttu-unspoilered').count()).toBe(1);
  expect(left).toBeLessThan(3);
});
