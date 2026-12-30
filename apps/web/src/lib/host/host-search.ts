/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { getCharacterCount } from '$lib/functions/get-character-count';
import { registerHostCommand } from '$lib/host/host-bridge';
import { getPeekPosition } from '$lib/host/host-position';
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

/** What the reader does for a search session. */
interface HostReader {
  /** Saves the bookmark on the page shown. */
  save(): Promise<void>;
  pauseTracker(): void;
  resumeTracker(): void;
}

/** A page of the book, as the user left it. */
interface PageLeft {
  section: number;
  scrollPosition: number;
  width: number;
  height: number;
  /** Offset of the first visible character in the section, to find the page after a resize. */
  firstVisible: number;
  /** The first character after the page: what the later matches come after. */
  end: ScreenEnd;
}

interface ScreenEnd {
  section: number;
  start: number;
}

/** Name of the shown match's highlight: not the looked-up word's, which comes and goes over it. */
export const SEARCH_HIGHLIGHT_NAME = 'ttu-host-search';

/** Characters shown on each side of a match. */
const CONTEXT = 40;

/** How long a search may hold the thread, in ms. */
const SLICE = 30;

/** The sections already read: their text never changes while the book is open. */
const sectionTexts = new WeakMap<Element, SectionText>();

let lastSearch = 0;

let reader: HostReader | undefined;

/** The page to return to, from the first match shown to the end of the search. */
let pageLeft: PageLeft | undefined;

/** Whether the user turned a page and the bookmark was not saved since. */
let saveDue = false;

/** The last command that moves the page: each waits for the one before. */
let lastMove: Promise<unknown> = Promise.resolve();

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
 * Offset of the first character of `map` whose place passes `test`, as do all those after it, or the
 * length of `map` if none does. What is not displayed has no place: the next displayed character
 * stands for it.
 */
function firstPlaced(map: TextMap, test: (rect: DOMRect) => boolean) {
  const passes = (offset: number, limit: number) => {
    for (let i = offset; i < limit; i += 1) {
      const rect = rangesOf(map, i, i + 1)[0]?.getClientRects()[0];
      if (rect) {
        return test(rect);
      }
    }
    return true;
  };

  let low = 0;
  let high = map.text.length;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (passes(middle, high)) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }

  return low;
}

/** The first character after the screen. */
function screenEnd(view: HostView): ScreenEnd {
  const section = view.currentSection();
  const live = view.liveSection(section);

  return {
    section,
    start: live ? firstPlaced(mapText(live), (rect) => view.isBeyondScreen(rect)) : 0
  };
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

  const end = pageLeft?.end ?? screenEnd(view);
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

function currentPage(view: HostView): PageLeft {
  const section = view.currentSection();
  const live = view.liveSection(section);

  return {
    section,
    scrollPosition: view.scrollPosition(),
    width: window.innerWidth,
    height: window.innerHeight,
    firstVisible: live ? firstPlaced(mapText(live), (rect) => !view.isBeforeScreen(rect)) : 0,
    end: screenEnd(view)
  };
}

/** Shows the characters of a section from `start` to `end`, and returns their ranges. */
async function showText(section: number, start: number, end: number) {
  await getHostView()?.showSection(section);

  const view = getHostView();
  const live = view?.liveSection(section);
  const ranges = live ? rangesOf(mapText(live), start, end) : [];
  const rect = ranges[0]?.getClientRects()[0];

  if (rect) {
    view?.showRect(rect);
  }

  return ranges;
}

function isLocator(value: unknown): value is Locator {
  const { section, start, length } = (value ?? {}) as Partial<Locator>;
  return [section, start, length].every((part) => typeof part === 'number');
}

async function showMatch({ locator }: Record<string, unknown>) {
  await getHostView()?.ready();
  const view = getHostView();

  if (!view || !isLocator(locator)) {
    throw new Error('no such match');
  }

  if (!pageLeft) {
    const page = currentPage(view);
    // The page left is still shown: this is the last time it can be saved.
    const saved = saveDue ? reader?.save() : undefined;

    pageLeft = page;
    reader?.pauseTracker();
    await saved;
  }

  const { section, start, length } = locator;
  const ranges = await showText(section, start, start + length);

  CSS.highlights?.set(SEARCH_HIGHLIGHT_NAME, new Highlight(...ranges));
}

function nextFrame() {
  return new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

async function endSearch() {
  CSS.highlights?.delete(SEARCH_HIGHLIGHT_NAME);

  if (!pageLeft) {
    return;
  }

  const { section, scrollPosition, width, height, firstVisible } = pageLeft;

  if (width === window.innerWidth && height === window.innerHeight) {
    await getHostView()?.showSection(section);
    getHostView()?.scrollTo(scrollPosition);
    // A page turn still being animated moves the page a little further: once more, now it is over.
    await nextFrame();
    getHostView()?.scrollTo(scrollPosition);
  } else {
    await showText(section, firstVisible, firstVisible + 1);
  }

  // The return's own scroll event comes with the next frame, and must not make a save due.
  await nextFrame();
  await nextFrame();
  pageLeft = undefined;
  reader?.resumeTracker();
}

/** Runs `command` once those before it are done, so that each finds the page as they left it. */
function inTurn(command: (args: Record<string, unknown>) => Promise<void>) {
  return (args: Record<string, unknown>) => {
    const move = lastMove.then(() => command(args));
    lastMove = move.catch(() => undefined);
    return move;
  };
}

/** The open book's reader, or undefined once it is closed, which forgets the search. */
export function setHostReader(hostReader: HostReader | undefined) {
  reader = hostReader;
  pageLeft = undefined;
  saveDue = false;
  lastMove = Promise.resolve();
}

/** Whether the bookmark must stay where it is: in a peek, and while a match is shown. */
export function isSavingSuspended() {
  return pageLeft !== undefined || getPeekPosition() !== undefined;
}

/** The user turned a page: the bookmark is to be saved, unless it is during a search. */
export function markSaveDue() {
  if (!isSavingSuspended()) {
    saveDue = true;
  }
}

export function clearSaveDue() {
  saveDue = false;
}

export function isSaveDue() {
  return saveDue;
}

export function initHostSearch() {
  registerHostCommand('find', find);
  registerHostCommand('showMatch', inTurn(showMatch));
  registerHostCommand('endSearch', inTurn(endSearch));
}
