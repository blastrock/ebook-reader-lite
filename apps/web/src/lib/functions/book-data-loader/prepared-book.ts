/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { firstValueFrom, shareReplay, type Observable, type Subscription } from 'rxjs';
import type { BooksDbBookData } from '$lib/data/database/books-db/versions/books-db';
import { database, hideSpoilerImageMode$, viewMode$ } from '$lib/data/store';
import { ViewMode } from '$lib/data/view-mode';
import loadBookData, { type LoadedBook } from '$lib/functions/book-data-loader/load-book-data';

interface PreparedBook {
  data: BooksDbBookData;
  loaded$: Observable<LoadedBook>;
  /** Keeps the book, and its images, until the reader has it. */
  subscription: Subscription;
}

let prepared: PreparedBook | undefined;

export async function readBook(id: number) {
  performance.mark('ttu-read-book');

  return database.getData(id);
}

/** What the reader displays of a book, with the current settings. */
export function loadBook(data: BooksDbBookData) {
  if (prepared?.data === data) {
    const { loaded$, subscription } = prepared;
    prepared = undefined;
    // Once the reader has subscribed.
    setTimeout(() => subscription.unsubscribe());
    return loaded$;
  }

  return loadBookData(
    data,
    '.book-content',
    viewMode$.getValue() === ViewMode.Paginated,
    hideSpoilerImageMode$.getValue()
  );
}

/** Reads a book before it is opened, if there is such a book. One at a time. */
export async function prepareBook(id: number) {
  const data = await readBook(id);

  prepared?.subscription.unsubscribe();
  prepared = undefined;

  if (data) {
    const loaded$ = loadBook(data).pipe(shareReplay({ refCount: true, bufferSize: 1 }));
    prepared = { data, loaded$, subscription: loaded$.subscribe() };
    await firstValueFrom(loaded$);
  }
}

/** The book prepared, if it is this one. */
export function preparedBookData(id: number) {
  return prepared?.data.id === id ? prepared.data : undefined;
}
