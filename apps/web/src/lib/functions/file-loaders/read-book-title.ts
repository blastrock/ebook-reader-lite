/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { BlobReader, TextWriter, ZipReader } from '@zip.js/zip.js';
import epubTitle from './epub/epub-title';
import { epubEntryMap, readEpubPackage } from './epub/extract-epub';
import htmlzTitle from './htmlz/htmlz-title';
import { txtTitle } from './txt/load-txt';
import initZipSettings from './utils/init-zip-settings';

initZipSettings();

/**
 * The title `importBooks` would store `file` under, read without loading the
 * book: only the files that name it. Formats are told apart as `importBooks`
 * does. Usually a string, but the XML parser may read a title as a number,
 * a boolean, an array or an object, and the loaders store it as it is.
 */
export default async function readBookTitle(file: File): Promise<unknown> {
  if (file.name.endsWith('.txt')) {
    return txtTitle(file.name);
  }

  const reader = new ZipReader(new BlobReader(file));
  try {
    const entries = await reader.getEntries();

    if (file.name.endsWith('.epub')) {
      const { contents } = await readEpubPackage(epubEntryMap(entries));
      return epubTitle(contents, file.name);
    }

    const metadata = entries.find((entry) => entry.filename === 'metadata.opf');
    const metadataOpf =
      metadata?.getData && !metadata.directory ? await metadata.getData(new TextWriter()) : '';
    return htmlzTitle(metadataOpf, file.name);
  } finally {
    await reader.close();
  }
}
