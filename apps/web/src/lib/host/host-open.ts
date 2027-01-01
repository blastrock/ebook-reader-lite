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
import { getHostView, nextHostView } from '$lib/host/host-view';

async function hasBook(id: number) {
  return (await (await database.db).getKey('data', id)) !== undefined;
}

/** Goes to a book, and waits for it to be shown. */
async function showBook(id: number, peek?: number) {
  const opened = nextHostView();
  const query = new URLSearchParams({ id: `${id}` });
  if (peek !== undefined) {
    query.set('peek', `${peek}`);
  }

  await goto(`${pagePath}/b?${query}`, { keepFocus: true });
  const view = await opened;
  // What opens the book comes right after its view.
  await nextFrame();
  await view.ready();
}

/** Whether the page shows that book at its bookmark. */
function isOpen(id: number) {
  const query = new URLSearchParams(window.location.search);

  return !!getHostView() && query.get('id') === `${id}` && !query.has('peek');
}

/**
 * Loads the reader ahead of time, and opens the book `id` if it is given and there: the one likely
 * to be asked for.
 */
async function prepareReader({ id }: Record<string, unknown>) {
  await preloadCode(`${pagePath}/b`);

  if (typeof id === 'number' && (await hasBook(id))) {
    await showBook(id);
  }
}

/** Opens a book without loading another page, and waits for it to be shown. */
async function openBook({ id, peek }: Record<string, unknown>) {
  if (typeof id !== 'number') {
    throw new Error('openBook: id must be a number');
  }
  if (!(await hasBook(id))) {
    throw new Error(`openBook: no book ${id}`);
  }

  if (typeof peek === 'number') {
    await showBook(id, peek);
  } else if (isOpen(id)) {
    await getHostView()!.ready();
  } else {
    await showBook(id);
  }

  await nextFrame();
  await nextFrame();
}

/** One after the other: a book asked for while another is being prepared waits for it. */
let lastOpening: Promise<unknown> = Promise.resolve();

function inTurn(command: (args: Record<string, unknown>) => Promise<void>) {
  return (args: Record<string, unknown>) => {
    const opening = lastOpening.then(() => command(args));
    lastOpening = opening.catch(() => undefined);
    return opening;
  };
}

export function initHostOpen() {
  registerHostCommand('prepareReader', inTurn(prepareReader));
  registerHostCommand('openBook', inTurn(openBook));
}
