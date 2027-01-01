/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { storage } from '$lib/data/window/navigator/storage';
import { database, requestPersistentStorage$ } from '$lib/data/store';
import { logger } from '$lib/data/logger';
import loadEpub from '$lib/functions/file-loaders/epub/load-epub';
import loadHtmlz from '$lib/functions/file-loaders/htmlz/load-htmlz';
import loadTxt from '$lib/functions/file-loaders/txt/load-txt';

function loadBook(document: Document, file: File, importedAt: number) {
  if (file.name.endsWith('.epub')) {
    return loadEpub(file, document, importedAt);
  }
  if (file.name.endsWith('.txt')) {
    return loadTxt(file, importedAt);
  }
  return loadHtmlz(file, document, importedAt);
}

/**
 * Imports book files, one at a time. A file that cannot be imported does not stop the others: the
 * last error is returned, empty if there was none.
 */
export async function importBooks(document: Document, files: File[]) {
  const importedAt = new Date().getTime();
  let errorMessage = '';

  if (requestPersistentStorage$.getValue()) {
    await storage.persist().catch(() => false);
  }

  for (const file of files) {
    let title = file.name;

    try {
      const book = await loadBook(document, file, importedAt);
      title = book.title;
      await database.saveBook(book);
    } catch (error: any) {
      errorMessage = `Error importing ${title}: ${error.message}`;
      logger.error(errorMessage);
    }
  }

  return errorMessage;
}
