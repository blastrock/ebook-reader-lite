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

test('counts from the places already known, and only from there', async ({ page }) => {
  const result = await page.evaluate(() => {
    const section = document.createElement('div');
    section.innerHTML = Array.from({ length: 50 }, (_, i) => `<p>第${i}段、<b>漢字</b>。</p>`).join(
      ''
    );
    const plain = new sectionText.SectionText(section);
    const offsets = Array.from({ length: plain.length + 1 }, (_, i) => i);
    const expected = offsets.map((offset) => plain.countBefore(offset));
    const known = [0, 100, 200, 300].map((offset) => [offset, expected[offset]] as const);
    const counts = Array.from({ length: plain.count + 1 }, (_, i) => i);

    const helped = new sectionText.SectionText(section);
    helped.setKnownCounts(
      known.map(([offset]) => offset),
      known.map(([, count]) => count)
    );
    // Asked in any order.
    const shuffled = [...offsets].sort((a, b) => ((a * 7919) % 401) - ((b * 7919) % 401));
    const found = new Map(shuffled.map((offset) => [offset, helped.countBefore(offset)]));

    // Wrong on purpose: what comes after is counted from it.
    const trusting = new sectionText.SectionText(section);
    trusting.setKnownCounts([0, 200], [0, 1000]);

    return {
      same: offsets.every((offset) => found.get(offset) === expected[offset]),
      offsets: counts.every((count) => helped.offsetOfCount(count) === plain.offsetOfCount(count)),
      trusted: trusting.countBefore(210) - 1000 === expected[210] - expected[200]
    };
  });

  expect(result).toEqual({ same: true, offsets: true, trusted: true });
});
