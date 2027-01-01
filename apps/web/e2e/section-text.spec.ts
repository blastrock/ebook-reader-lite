/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { expect, test } from '@playwright/test';
import type * as SectionTextModule from '../src/lib/components/book-reader/book-reader-paged/section-text';
import { exposeModule } from './bundle';

declare const sectionText: typeof SectionTextModule;

const SECTION =
  '<p>　彼は<ruby>漢字<rt>かんじ</rt></ruby>を。<img src="data:,"><br>ABC</p>\n<p>次<img class="gaiji" src="data:,"></p>';

test.beforeEach(async ({ page }) => {
  await page.setContent(`<div id="section">${SECTION}</div>`);
  await exposeModule(
    page,
    'components/book-reader/book-reader-paged/section-text.ts',
    'sectionText'
  );
});

test('counts text outside furigana, images and line breaks', async ({ page }) => {
  const result = await page.evaluate(() => {
    const text = new sectionText.SectionText(document.getElementById('section')!);
    return [text.length, text.count];
  });

  // The first seven characters, with their full-width space, image, br, ABC (3), newline, 次, gaiji: the gaiji is a character to ttu too.
  expect(result).toEqual([15, 10]);
});

test('goes from an offset to a place and back', async ({ page }) => {
  const result = await page.evaluate(() => {
    const section = document.getElementById('section')!;
    const text = new sectionText.SectionText(section);
    const kanji = section.querySelector('ruby')!.firstChild!;
    const furigana = section.querySelector('rt')!.firstChild!;
    const image = section.querySelector('img')!;
    const parent = image.parentNode!;
    const imageIndex = Array.from(parent.childNodes).indexOf(image);
    const at3 = text.pointAt(3);
    const at7 = text.pointAt(7);

    return {
      at3: at3.node === kanji && at3.offset === 0,
      at7: at7.node === parent && at7.offset === imageIndex,
      end: text.offsetOf(text.pointAt(text.length)),
      kanji: text.offsetOf({ node: kanji, offset: 1 }),
      image: text.offsetOf({ node: parent, offset: imageIndex }),
      furigana: text.offsetOf({ node: furigana, offset: 1 }),
      outside: text.offsetOf({ node: document.body, offset: 0 }),
      all: Array.from({ length: text.length }, (_, i) => text.offsetOf(text.pointAt(i)))
    };
  });

  expect(result).toEqual({
    at3: true,
    at7: true,
    end: 15,
    kanji: 4,
    image: 7,
    furigana: undefined,
    outside: undefined,
    all: Array.from({ length: 15 }, (_, i) => i)
  });
});

test('converts to and from bookmark units', async ({ page }) => {
  const result = await page.evaluate(() => {
    const text = new sectionText.SectionText(document.getElementById('section')!);
    return {
      before: [0, 1, 3, 6, 7, 9, 10, 12, 14, 15].map((offset) => text.countBefore(offset)),
      offsets: [0, 2, 4, 5, 8, 9, 10, 99].map((count) => text.offsetOfCount(count))
    };
  });

  expect(result).toEqual({
    before: [0, 0, 2, 5, 5, 5, 6, 8, 9, 10],
    offsets: [1, 3, 5, 9, 13, 14, 15, 15]
  });
});

test('a surrogate pair counts for one bookmark unit', async ({ page }) => {
  const result = await page.evaluate(() => {
    const section = document.createElement('div');
    section.innerHTML = '<p>𠮟る</p>';
    const text = new sectionText.SectionText(section);
    return [text.length, text.count, text.countBefore(2), text.offsetOfCount(1)];
  });

  expect(result).toEqual([3, 2, 1, 2]);
});
