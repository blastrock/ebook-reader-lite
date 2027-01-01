/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { SavedPageTable } from '$lib/components/book-reader/book-reader-paged/page-table';
import type { ReaderStyle } from '$lib/components/book-reader/reader-style';
import { logger } from '$lib/data/logger';

/**
 * To change whenever pages are cut or measured in another way, or style sheets prepared in another
 * way: what was kept before is then ignored.
 */
export const PAGE_LAYOUT_VERSION = 1;

/** Layouts kept for each book: two font sizes, upright and sideways. */
const LAYOUTS_PER_BOOK = 4;

/** What is worked out from a book whatever its layout. */
export interface PreparedBook {
  styleSheet: string;
  /** Bookmark units of each section. */
  counts: number[];
}

interface PagesDb extends DBSchema {
  books: { key: number; value: PreparedBook & { version: number; modified: number } };
  tables: { key: [book: number, layout: string, section: number]; value: SavedPageTable };
  layouts: { key: [book: number, layout: string]; value: { usedAt: number } };
}

/** Names a layout: everything that can move a page break. */
export function layoutKey(style: ReaderStyle, width: number, height: number) {
  return JSON.stringify([
    PAGE_LAYOUT_VERSION,
    navigator.userAgent,
    window.devicePixelRatio,
    width,
    height,
    Object.entries(style).sort(([a], [b]) => (a < b ? -1 : 1))
  ]);
}

let opening: Promise<IDBPDatabase<PagesDb>> | undefined;

function open() {
  opening ??= openDB<PagesDb>('ttu-pages', 1, {
    upgrade(db) {
      db.createObjectStore('books');
      db.createObjectStore('tables');
      db.createObjectStore('layouts');
    }
  });

  return opening;
}

/** What is kept can always be measured again: a failure costs time, and nothing else. */
async function attempt<T>(what: string, action: (db: IDBPDatabase<PagesDb>) => Promise<T>) {
  try {
    return await action(await open());
  } catch (error: any) {
    opening = undefined;
    logger.warn(`Cannot ${what}: ${error.message}`);
    return undefined;
  }
}

/** All the keys of a book, or of one of its layouts. */
function keysOf(...start: [number] | [number, string]) {
  return IDBKeyRange.bound(start, [...start, []]);
}

/** What was already worked out from the books. Never rejects. */
export const pageCache = {
  /** What was prepared from a book, unless the book was modified since. */
  loadBook(book: number, modified: number) {
    return attempt('read what was prepared from a book', async (db) => {
      const kept = await db.get('books', book);

      return kept?.version === PAGE_LAYOUT_VERSION && kept.modified === modified
        ? ({ styleSheet: kept.styleSheet, counts: kept.counts } as PreparedBook)
        : undefined;
    });
  },

  async saveBook(book: number, modified: number, prepared: PreparedBook) {
    await attempt('keep what was prepared from a book', (db) =>
      db.put('books', { ...prepared, version: PAGE_LAYOUT_VERSION, modified }, book)
    );
  },

  load(book: number, layout: string, section: number) {
    return attempt('read the pages of a book', async (db) => {
      const table = await db.get('tables', [book, layout, section]);

      if (table) {
        await db.put('layouts', { usedAt: Date.now() }, [book, layout]);
      }

      return table;
    });
  },

  async save(book: number, layout: string, section: number, table: SavedPageTable) {
    await attempt('keep the pages of a book', async (db) => {
      const tx = db.transaction(['tables', 'layouts'], 'readwrite');
      const tables = tx.objectStore('tables');
      const layouts = tx.objectStore('layouts');

      await tables.put(table, [book, layout, section]);
      await layouts.put({ usedAt: Date.now() }, [book, layout]);

      const [keys, values] = await Promise.all([
        layouts.getAllKeys(keysOf(book)),
        layouts.getAll(keysOf(book))
      ]);
      const oldest = keys
        .map((key, i) => ({ key, usedAt: values[i].usedAt }))
        .sort((a, b) => b.usedAt - a.usedAt)
        .slice(LAYOUTS_PER_BOOK);

      for (const { key } of oldest) {
        await layouts.delete(key);
        await tables.delete(keysOf(...key));
      }

      await tx.done;
    });
  },

  async deleteBook(book: number) {
    await attempt('forget the pages of a book', async (db) => {
      const tx = db.transaction(['books', 'tables', 'layouts'], 'readwrite');

      await tx.objectStore('books').delete(book);
      await tx.objectStore('tables').delete(keysOf(book));
      await tx.objectStore('layouts').delete(keysOf(book));
      await tx.done;
    });
  }
};
