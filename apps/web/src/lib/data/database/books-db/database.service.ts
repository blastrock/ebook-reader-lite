/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { from, type Observable } from 'rxjs';
import { map, shareReplay } from 'rxjs/operators';
import type { IDBPDatabase } from 'idb';
import type BooksDb from '$lib/data/database/books-db/versions/books-db';
import type {
  BooksDbBookData,
  BooksDbBookmarkData
} from '$lib/data/database/books-db/versions/books-db';

const LAST_ITEM_KEY = 0;

export class DatabaseService {
  private db$: Observable<Awaited<typeof this.db>>;

  isReady$: Observable<boolean>;

  constructor(public db: Promise<IDBPDatabase<BooksDb>>) {
    this.db$ = from(db).pipe(shareReplay({ refCount: true, bufferSize: 1 }));
    this.isReady$ = this.db$.pipe(map((x) => !!x));
  }

  async getData(dataId: number) {
    if (!Number.isNaN(dataId)) {
      const db = await this.db;
      return db.get('data', dataId);
    }
    return undefined;
  }

  /** Stores a book and returns its id. A book with the same title is replaced and keeps its id. */
  async saveBook(data: Omit<BooksDbBookData, 'id'>) {
    const db = await this.db;
    const tx = db.transaction('data', 'readwrite');
    const id = await tx.store.index('title').getKey(data.title);
    const savedId =
      id === undefined
        ? // Until https://github.com/jakearchibald/idb/issues/150 resolves
          await tx.store.add(data as BooksDbBookData)
        : await tx.store.put({ ...data, id });

    await tx.done;

    return savedId;
  }

  /** Deletes a book and everything kept about it. */
  async deleteBook(id: number) {
    const db = await this.db;
    const tx = db.transaction(
      [
        'data',
        'bookmark',
        'lastItem',
        'statistic',
        'lastModified',
        'audioBook',
        'subtitle',
        'handle'
      ],
      'readwrite'
    );
    const title = (await tx.objectStore('data').get(id))?.title;

    if ((await tx.objectStore('lastItem').get(LAST_ITEM_KEY))?.dataId === id) {
      await tx.objectStore('lastItem').delete(LAST_ITEM_KEY);
    }

    await tx.objectStore('bookmark').delete(id);

    if (title) {
      const ofTitle = IDBKeyRange.bound([title], [title, []]);

      await tx.objectStore('statistic').delete(ofTitle);
      await tx.objectStore('lastModified').delete(ofTitle);
      await tx.objectStore('handle').delete(ofTitle);
      await tx.objectStore('audioBook').delete(title);
      await tx.objectStore('subtitle').delete(title);
    }

    await tx.objectStore('data').delete(id);
    await tx.done;
  }

  async getBookmark(dataId: number) {
    const db = await this.db;
    return db.get('bookmark', dataId);
  }

  async putBookmark(bookmarkData: BooksDbBookmarkData) {
    const db = await this.db;

    return db.put('bookmark', bookmarkData);
  }
}
