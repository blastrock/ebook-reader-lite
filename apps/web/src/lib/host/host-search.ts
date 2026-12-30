/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { getCharacterCount } from '$lib/functions/get-character-count';
import { registerHostCommand } from '$lib/host/host-bridge';
import { mapText, paragraphsOf, rangesOf, type TextMap, type TextSpan } from '$lib/host/host-text';
import { getHostView, type HostView } from '$lib/host/host-view';

/** Where a match is: UTF-16 offsets in its section's text without furigana. */
interface Locator {
  section: number;
  start: number;
  length: number;
}

interface Match {
  before: string;
  match: string;
  after: string;
  /** Percentage of the book. */
  place: number;
  /** Whether it comes after the page the search was made from. */
  isLater: boolean;
  locator: Locator;
}

interface SectionText {
  text: string;
  /** Each paragraph, with the characters counted before it in the section. */
  paragraphs: (TextSpan & { countBefore: number })[];
  count: number;
}

/** Characters shown on each side of a match. */
const CONTEXT = 40;

/** How long a search may hold the thread, in ms. */
const SLICE = 30;

/** The sections already read: their text never changes while the book is open. */
const sectionTexts = new WeakMap<Element, SectionText>();

let lastSearch = 0;

function count(text: string) {
  return getCharacterCount(document.createTextNode(text));
}

/** Lets the page respond. Not a timer: a hidden WebView slows chained timers down to one a second. */
function breathe() {
  return new Promise<void>((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(undefined);
  });
}

function readSection(section: Element) {
  let read = sectionTexts.get(section);

  if (!read) {
    const map = mapText(section);
    let counted = 0;

    const paragraphs = paragraphsOf(map).map((span) => {
      const countBefore = counted;
      counted += count(map.text.slice(span.start, span.end));
      return { ...span, countBefore };
    });
    read = { text: map.text, paragraphs, count: counted };
    sectionTexts.set(section, read);
  }

  return read;
}

/**
 * Offset of the first character of `map` that is after the screen, or its length if none is. What is
 * not displayed has no place: the next displayed character stands for it.
 */
function firstBeyondScreen(view: HostView, map: TextMap) {
  const isBeyond = (offset: number, limit: number) => {
    for (let i = offset; i < limit; i += 1) {
      const rect = rangesOf(map, i, i + 1)[0]?.getClientRects()[0];
      if (rect) {
        return view.isBeyondScreen(rect);
      }
    }
    return true;
  };

  let low = 0;
  let high = map.text.length;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (isBeyond(middle, high)) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }

  return low;
}

/** The first character after the screen. */
function screenEnd(view: HostView) {
  const section = view.currentSection();
  const live = view.liveSection(section);

  return { section, start: live ? firstBeyondScreen(view, mapText(live)) : 0 };
}

async function find({ text, limit }: Record<string, unknown>) {
  lastSearch += 1;
  const search = lastSearch;
  const matches: Match[] = [];
  const view = getHostView();

  if (!view) {
    throw new Error('no book is open');
  }
  if (typeof text !== 'string' || !text || typeof limit !== 'number') {
    return { matches, truncated: false };
  }

  const end = screenEnd(view);
  const sections = Array.from(view.sections());
  const positions: number[] = [];
  let truncated = false;
  let total = 0;
  let sliceStart = -Infinity;

  for (let section = 0; section < sections.length; section += 1) {
    if (performance.now() - sliceStart > SLICE) {
      await breathe();
      if (search !== lastSearch) {
        return { matches: [], truncated: false };
      }
      sliceStart = performance.now();
    }

    const read = readSection(sections[section]);

    for (const paragraph of truncated ? [] : read.paragraphs) {
      const content = read.text.slice(paragraph.start, paragraph.end);
      let at = content.indexOf(text);

      while (at !== -1 && matches.length < limit) {
        const start = paragraph.start + at;
        const after = at + text.length;

        positions.push(total + paragraph.countBefore + count(content.slice(0, at)));
        matches.push({
          before: content.slice(Math.max(0, at - CONTEXT), at),
          match: text,
          after: content.slice(after, after + CONTEXT),
          place: 0,
          isLater: section > end.section || (section === end.section && start >= end.start),
          locator: { section, start, length: text.length }
        });
        at = content.indexOf(text, after);
      }
      truncated = at !== -1;
      if (truncated) {
        break;
      }
    }
    total += read.count;
  }

  matches.forEach((match, i) => {
    match.place = Math.floor((100 * positions[i]) / total);
  });

  return { matches, truncated };
}

export function initHostSearch() {
  registerHostCommand('find', find);
}
