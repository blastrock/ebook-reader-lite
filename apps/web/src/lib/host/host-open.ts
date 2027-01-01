/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { goto, preloadCode } from '$app/navigation';
import { pagePath } from '$lib/data/env';
import { database } from '$lib/data/store';
import { nextFrame } from '$lib/functions/next-frame';
import { registerHostCommand } from '$lib/host/host-bridge';
import { nextHostView } from '$lib/host/host-view';

/** Loads the reader ahead of time, and a book if `id` is given: the one likely to be opened. */
async function prepareReader({ id }: Record<string, unknown>) {
  const [{ prepareBook }] = await Promise.all([
    import('$lib/functions/book-data-loader/prepared-book'),
    preloadCode(`${pagePath}/b`)
  ]);

  if (typeof id === 'number') {
    await prepareBook(id);
  }
}

/** Opens a book without loading another page, and waits for it to be shown. */
async function openBook({ id, peek }: Record<string, unknown>) {
  if (typeof id !== 'number') {
    throw new Error('openBook: id must be a number');
  }
  if ((await (await database.db).getKey('data', id)) === undefined) {
    throw new Error(`openBook: no book ${id}`);
  }

  const opened = nextHostView();
  const query = new URLSearchParams({ id: `${id}` });
  if (typeof peek === 'number') {
    query.set('peek', `${peek}`);
  }

  await goto(`${pagePath}/b?${query}`);
  const view = await opened;
  // What opens the book comes right after its view.
  await nextFrame();
  await view.ready();
  await nextFrame();
  await nextFrame();
}

export function initHostOpen() {
  registerHostCommand('prepareReader', prepareReader);
  registerHostCommand('openBook', openBook);
}
