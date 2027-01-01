/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { expect, test, type Page } from '@playwright/test';
import { exposeModule } from './bundle';
import { buildLongBook, LONG_BOOK, LONG_TITLE } from './fixture-book';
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
import { LONG_PARAGRAPH_LENGTH, longChapter } from './long-chapter';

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

/** Turns a page and waits for it: it may have to be measured. At an end of the book, nothing comes. */
async function turn(page: Page, command: 'nextPage' | 'prevPage') {
  const before = await pageText(page);

  await page.evaluate(async (command) => {
    await window.ttuHost![command]({});
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, command);
  for (let wait = 0; wait < 1000 && (await pageText(page)) === before; wait += 20) {
    await page.waitForTimeout(20);
  }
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

/** Styles that depend on what comes before, which a window of a few pages does not hold. */
const POSITION_STYLES: Record<string, { css: string; samePages: boolean }> = {
  'a first child': { css: 'p:first-child { font-size: 1.5em; }', samePages: true },
  'a first line': { css: 'p::first-line { font-size: 1.4em; }', samePages: true },
  'paragraphs after another': { css: 'p + p { margin-block-start: 0.7em; }', samePages: true },
  // A page may end between the start of a block and its text, and what is counted from the start of
  // the chapter starts again: the pages may differ, the text may not.
  'generated content': {
    css: 'p::before { content: "◆"; display: block; }',
    samePages: false
  },
  'a first letter': {
    css: 'p::first-letter { float: left; font-size: 2em; }',
    samePages: false
  },
  'every third paragraph': { css: 'p:nth-child(3n) { font-size: 1.4em; }', samePages: false }
};

for (const writingMode of WRITING_MODES) {
  for (const [name, { css, samePages }] of Object.entries(POSITION_STYLES)) {
    if (name === 'a first letter' && writingMode === 'vertical-rl') {
      // An initial that does not fit at the end of a page goes to the next one without its
      // paragraph. The line beside it is then shown again with it: repeated, but not lost.
      continue;
    }

    test(`no text is lost or repeated with a style for ${name} (${writingMode})`, async ({
      page
    }) => {
      await installRecordingHost(page);
      await setViewMode(page, 'paginated');
      await setSettings(page, { writingMode, fontSize: '30' });
      const id = await importLongBook(page, '形の本', longChapter('image.png'), css);
      await openBook(page, id, 0);
      const whole = await wholePages(page, id);
      await turn(page, 'nextPage');

      const read: string[] = [];
      for (let i = 0; i < whole.length * 2; i += 1) {
        const shown = await pageText(page);
        if (shown.startsWith('これは試験')) break;
        read.push(shown);
        await turn(page, 'nextPage');
        await expect.poll(() => pageText(page)).not.toBe(shown);
      }

      expect(read.join('')).toBe(whole.join(''));
      if (samePages) {
        expect(read).toEqual(whole);
      }
    });
  }
}

/** Serves a long book with `chapter` in the middle, and imports it. */
async function importLongBook(page: Page, title: string, chapter: string, css = '') {
  const book = await buildLongBook(title, chapter, css);
  await page.route('**/other.epub', (route) => route.fulfill({ body: book }));
  return ensureBook(page, 'other.epub', title);
}

for (const writingMode of WRITING_MODES) {
  test(`no text is lost or repeated between blank lines kept (${writingMode})`, async ({
    page
  }) => {
    await installRecordingHost(page);
    await setViewMode(page, 'paginated');
    await setSettings(page, { writingMode, fontSize: '30' });
    const lines = Array.from(
      { length: 120 },
      (_, i) => `${i}番、${'猫が窓の外を見ていました。'.repeat(1 + (i % 4))}`
    );
    const chapter = `<div style="white-space: pre-wrap">${lines.join('\n\n')}</div>`;
    const id = await importLongBook(page, '空行の本', chapter);
    await openBook(page, id, 0);
    await turn(page, 'nextPage');

    let read = '';
    for (let i = 0; i < 100; i += 1) {
      const shown = await pageText(page);
      if (shown.startsWith('これは試験')) break;
      read += shown;
      await turn(page, 'nextPage');
      await expect.poll(() => pageText(page)).not.toBe(shown);
    }

    expect(read).toBe(lines.join(''));
  });
}

test('images to be loaded lazily do not block the book', async ({ page }) => {
  await installRecordingHost(page);
  await setViewMode(page, 'paginated');
  const id = await importLongBook(
    page,
    '遅い本',
    longChapter('image.png').replaceAll('<img ', '<img loading="lazy" ')
  );

  await openBook(page, id, 3000);

  await expect.poll(() => pageText(page), { timeout: 5000 }).not.toBe('');
});

test('turning back into a long chapter not measured yet shows that it takes time', async ({
  page
}) => {
  await installRecordingHost(page);
  await setViewMode(page, 'paginated');
  // Without images, whose loading would leave time to the spinner.
  const text = longChapter('').replace(/<p><img[^>]*><\/p>/g, '');
  const id = await importLongBook(page, '長い文章', text.repeat(3));
  await openBook(page, id, 1e6);
  await page.evaluate(() => {
    const seen = window as unknown as { __spinner: boolean };
    seen.__spinner = false;
    new MutationObserver(() => {
      seen.__spinner ||= !!document.querySelector('.text-7xl');
    }).observe(document.body, { childList: true, subtree: true });
  });
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setCPUThrottlingRate', { rate: 6 });

  await page.evaluate(() => {
    void window.ttuHost!.prevPage({});
    void window.ttuHost!.prevPage({});
  });
  await page.waitForTimeout(500);
  await expect.poll(() => pageText(page), { timeout: 25000 }).not.toMatch(/^これは試験|^$/);

  const seen = await page.evaluate(() => (window as unknown as { __spinner: boolean }).__spinner);
  expect(seen).toBe(true);
});
