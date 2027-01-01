/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

const SENTENCES = [
  '家の前まで来ると、居間と台所に<ruby>灯<rt>あか</rt></ruby>りが灯っているのが見えた。',
  '靴を脱ぎながら大声で呼びかけるが返事はない。',
  'それにしても今日はずいぶん遅くなってしまった、急がなければ。',
  '<ruby>田<rt>た</rt>中<rt>なか</rt></ruby>は<em>ギョッ</em>とした。',
  '「ABCと123」と書かれた紙が、机の上に置いてあった。',
  '包装紙と空き箱の横に、古い<ruby>冷凍庫<rt>れいとうこ</rt></ruby>がある。'
];

/** Characters of the paragraph of the long chapter that is longer than a page. */
export const LONG_PARAGRAPH_LENGTH = 3000;

const LONG_PARAGRAPH = Array.from(
  { length: LONG_PARAGRAPH_LENGTH },
  (_, i) => 'いろはにほへとちりぬるを、わかよたれそつねならむ。'[i % 25]
).join('');

/**
 * A chapter of some 300 paragraphs, always the same: furigana, blank lines, images, a heading, and a
 * paragraph longer than a page. `image` is the source of its images, 300 by 400.
 */
export function longChapter(image: string) {
  let seed = 7;
  const next = (limit: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * limit);
  };
  const blocks = ['<h2 style="margin: 2em 1em">長い章</h2>'];

  for (let i = 0; i < 300; i += 1) {
    if (i % 41 === 40) {
      blocks.push(`<p><img src="${image}" alt=""/></p>`);
    } else if (i % 17 === 16) {
      blocks.push('<p><br/></p><p><br/></p>');
    } else if (i === 150) {
      blocks.push(`<p>${LONG_PARAGRAPH}</p>`);
    } else {
      const sentences = Array.from({ length: 1 + next(5) }, () => SENTENCES[next(6)]);
      blocks.push(`<p>\u3000${sentences.join('')}</p>`);
    }
  }

  return `<div class="main">\n${blocks.join('\n')}\n</div>`;
}

/** The same kind of text as lines of a single block. */
export function oneBlockChapter() {
  return `<div>${Array.from({ length: 200 }, (_, i) => `\u3000${SENTENCES[i % 6]}${SENTENCES[(i * 5) % 6]}`).join('<br/>')}</div>`;
}

/** An image of the size `longChapter` asks for. */
export const IMAGE_300_400 =
  'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22300%22 height=%22400%22/%3E';
