/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { crc32, deflateSync } from 'node:zlib';
import { BlobWriter, configure, TextReader, Uint8ArrayReader, ZipWriter } from '@zip.js/zip.js';
import { longChapter } from './long-chapter';

/** File name of the fixture book, served next to the build. */
export const FIXTURE_BOOK = 'e2e-fixture.epub';

export const FIXTURE_TITLE = '試験の本';

const FILLER = 'これは試験のための文章です。猫が静かに窓の外を見ていました。';

/** Paragraphs of chapter 1: furigana and Latin letters in paragraph 6. */
export const CHAPTER_1 = Array.from({ length: 40 }, () => FILLER.repeat(3));
CHAPTER_1[5] = `彼は<ruby>漢字<rt>かんじ</rt></ruby>を書いた。ABCとあいうえお。${FILLER}`;

/** 田中, each kanji with its own furigana: two text nodes. */
const TANAKA = '<ruby>田<rt>た</rt>中<rt>なか</rt></ruby>';

// A name to search for. It takes the place of as many characters: positions do not move.
CHAPTER_1[20] = FILLER.repeat(3).replace('文章', TANAKA);

/**
 * Paragraphs of chapter 2: the target phrase in paragraph 11, a word holding another one (背負う,
 * 負う) in paragraph 13, the name searched for twice in paragraph 21 and at the end of paragraph 31,
 * which is longer than a page.
 */
export const CHAPTER_2 = Array.from({ length: 40 }, () => FILLER.repeat(3));
CHAPTER_2[10] = `目標の言葉はここにある。探偵が<ruby>謎<rt>なぞ</rt></ruby>を解いた。${FILLER}`;
CHAPTER_2[12] = `重い荷物を<ruby>背負<rt>せお</rt></ruby>う人がいた。${FILLER}`;
CHAPTER_2[20] = `その日、田中は「田中です」と言った。ああああ。${FILLER}`;
CHAPTER_2[30] = `${FILLER.repeat(80)}${TANAKA}が走った。${FILLER}`;

function chapter(n: number, paragraphs: string[]) {
  const body = paragraphs.map((p) => `<p>${p}</p>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="ja"><head><title>第${n}章</title></head>
<body><h1>第${n}章</h1>
${body}
</body></html>`;
}

const CONTAINER = `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`;

const PACKAGE = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">stash-test</dc:identifier>
<dc:title>${FIXTURE_TITLE}</dc:title><dc:language>ja</dc:language><meta property="dcterms:modified">2026-10-11T00:00:00Z</meta></metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/></manifest>
<spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>`;

const NAV = `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>目次</title></head>
<body><nav epub:type="toc"><ol><li><a href="c1.xhtml">第1章</a></li><li><a href="c2.xhtml">第2章</a></li></ol></nav></body></html>`;

/** A two-chapter EPUB 3 of `CHAPTER_1` and `CHAPTER_2`. */
export async function buildFixtureBook() {
  configure({ useWebWorkers: false });

  const writer = new ZipWriter(new BlobWriter('application/epub+zip'));
  // EPUB requires `mimetype` first and uncompressed.
  await writer.add('mimetype', new TextReader('application/epub+zip'), { level: 0 });
  await writer.add('META-INF/container.xml', new TextReader(CONTAINER));
  await writer.add('OEBPS/content.opf', new TextReader(PACKAGE));
  await writer.add('OEBPS/nav.xhtml', new TextReader(NAV));
  await writer.add('OEBPS/c1.xhtml', new TextReader(chapter(1, CHAPTER_1)));
  await writer.add('OEBPS/c2.xhtml', new TextReader(chapter(2, CHAPTER_2)));
  const blob = await writer.close();

  return Buffer.from(await blob.arrayBuffer());
}

/**
 * A two-chapter EPUB 3 (ttu's loader needs more than one manifest item) whose OPF `<metadata>` holds `metadataTitles`
 * verbatim: raw `dc:title` elements, or `''` for none. `twinText` makes both chapters the same, with
 * that text.
 */
export async function buildTinyEpub(metadataTitles: string, twinText?: string) {
  configure({ useWebWorkers: false });

  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">tiny</dc:identifier>
${metadataTitles}<dc:language>ja</dc:language></metadata>
<manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/>
<item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/></manifest>
<spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>`;

  const writer = new ZipWriter(new BlobWriter('application/epub+zip'));
  await writer.add('mimetype', new TextReader('application/epub+zip'), { level: 0 });
  await writer.add('META-INF/container.xml', new TextReader(CONTAINER));
  await writer.add('OEBPS/content.opf', new TextReader(opf));
  await writer.add('OEBPS/c1.xhtml', new TextReader(chapter(1, [twinText ?? FILLER])));
  await writer.add(
    'OEBPS/c2.xhtml',
    new TextReader(twinText ? chapter(1, [twinText]) : chapter(2, [FILLER]))
  );
  const blob = await writer.close();

  return Buffer.from(await blob.arrayBuffer());
}

/** An HTMLZ whose `metadata.opf` names `title`. */
export async function buildHtmlz(title: string) {
  configure({ useWebWorkers: false });

  const writer = new ZipWriter(new BlobWriter('application/zip'));
  await writer.add(
    'index.html',
    new TextReader(`<html><head><title>${title}</title></head><body><p>${FILLER}</p></body></html>`)
  );
  await writer.add('style.css', new TextReader(''));
  await writer.add(
    'metadata.opf',
    new TextReader(
      `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title></metadata></package>`
    )
  );
  const blob = await writer.close();

  return Buffer.from(await blob.arrayBuffer());
}

/** File name of the book with a long chapter, served next to the build. */
export const LONG_BOOK = 'e2e-long.epub';

export const LONG_TITLE = '長い本';

/** A grey PNG of the given size. */
function greyPng(width: number, height: number) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const frame = Buffer.alloc(8);
    frame.writeUInt32BE(data.length, 0);
    frame.writeUInt32BE(crc32(body), 4);
    return Buffer.concat([frame.subarray(0, 4), body, frame.subarray(4)]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  // A filter byte before each row.
  const rows = Buffer.alloc((width + 1) * height, 0x99);
  for (let y = 0; y < height; y += 1) {
    rows[y * (width + 1)] = 0;
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

/**
 * Three chapters: an image alone, `chapter`, by default `longChapter` with the same image, and ten
 * short paragraphs.
 */
export async function buildLongBook(
  title = LONG_TITLE,
  chapter = longChapter('image.png'),
  css = ''
) {
  configure({ useWebWorkers: false });

  const body = (content: string) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="ja"><head><title>章</title><link rel="stylesheet" type="text/css" href="book.css"/></head>
<body>${content}</body></html>`;
  const chapters = [
    '<p><img src="image.png" alt=""/></p>',
    chapter,
    Array.from({ length: 10 }, () => `<p>${FILLER}</p>`).join('')
  ];
  const ids = chapters.map((_, i) => `c${i + 1}`);
  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">long</dc:identifier>
<dc:title>${title}</dc:title><dc:language>ja</dc:language></metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="image" href="image.png" media-type="image/png"/>
<item id="css" href="book.css" media-type="text/css"/>
${ids.map((id) => `<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest>
<spine>${ids.map((id) => `<itemref idref="${id}"/>`).join('')}</spine></package>`;
  const nav = NAV.replace(
    /<ol>.*<\/ol>/,
    `<ol>${ids.map((id) => `<li><a href="${id}.xhtml">${id}</a></li>`).join('')}</ol>`
  );

  const writer = new ZipWriter(new BlobWriter('application/epub+zip'));
  await writer.add('mimetype', new TextReader('application/epub+zip'), { level: 0 });
  await writer.add('META-INF/container.xml', new TextReader(CONTAINER));
  await writer.add('OEBPS/content.opf', new TextReader(opf));
  await writer.add('OEBPS/nav.xhtml', new TextReader(nav));
  await writer.add('OEBPS/book.css', new TextReader(css));
  await writer.add('OEBPS/image.png', new Uint8ArrayReader(greyPng(300, 400)));
  for (const [i, chapter] of chapters.entries()) {
    await writer.add(`OEBPS/${ids[i]}.xhtml`, new TextReader(body(chapter)));
  }

  return Buffer.from(await (await writer.close()).arrayBuffer());
}
