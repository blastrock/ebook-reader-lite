/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { combineLatest, from, map, type Observable } from 'rxjs';
import {
  pageCache,
  type PreparedBook
} from '$lib/components/book-reader/book-reader-paged/page-cache';
import { SectionText } from '$lib/components/book-reader/book-reader-paged/section-text';
import type { BlurMode } from '$lib/data/blur-mode';
import type { BooksDbBookData } from '$lib/data/database/books-db/versions/books-db';
import formatBookDataHtml from './format-book-data-html';
import formatStyleSheet from './format-style-sheet';

export interface LoadedBook extends PreparedBook {
  /** The sections of the book, as its children. */
  content: HTMLElement;
}

/** What the reader needs of a book. What takes time to work out is kept for the next opening. */
export default function loadBookData(
  bookData: BooksDbBookData,
  parentSelector: string,
  isPaginated: boolean,
  blurMode: BlurMode
): Observable<LoadedBook> {
  const { id, lastBookModified } = bookData;

  return combineLatest([
    formatBookDataHtml(bookData, isPaginated, blurMode),
    from(pageCache.loadBook(id, lastBookModified))
  ]).pipe(
    map(([content, kept]) => {
      if (kept) {
        return { content, ...kept };
      }

      performance.mark('ttu-prepare');
      const prepared: PreparedBook = {
        styleSheet: formatStyleSheet(bookData, parentSelector),
        counts: Array.from(content.children, (section) => new SectionText(section).count)
      };
      void pageCache.saveBook(id, lastBookModified, prepared);

      return { content, ...prepared };
    })
  );
}
