/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import type { BehaviorSubject } from 'rxjs';
import type { BooksDbBookmarkData } from '$lib/data/database/books-db/versions/books-db';

export interface AutoScroller {
  wasAutoScrollerEnabled$: BehaviorSubject<boolean>;
  toggle: () => void;
  off: () => void;
}

export interface BookmarkManager {
  formatBookmarkData: (bookId: number) => BooksDbBookmarkData;

  scrollToBookmark: (bookmarkData: BooksDbBookmarkData) => void;

  /** Bookmark character count before the text node containing `range`. */
  charCountAtRange: (range: Range) => number;
}

export interface PageManager {
  nextPage: () => void;

  prevPage: () => void;
}
