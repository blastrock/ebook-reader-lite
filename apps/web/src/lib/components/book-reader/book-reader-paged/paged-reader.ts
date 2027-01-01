/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { Subject } from 'rxjs';
import { MeasureAhead } from '$lib/components/book-reader/book-reader-paged/measure-ahead';
import { pageCache } from '$lib/components/book-reader/book-reader-paged/page-cache';
import { extendTable, PageTable } from '$lib/components/book-reader/book-reader-paged/page-table';
import {
  cutWindow,
  findPageStarts,
  type PageGeometry
} from '$lib/components/book-reader/book-reader-paged/page-window';
import {
  SectionText,
  type DomPoint
} from '$lib/components/book-reader/book-reader-paged/section-text';
import type { BookmarkManager, PageManager } from '$lib/components/book-reader/types';
import type { BooksDbBookmarkData } from '$lib/data/database/books-db/versions/books-db';
import { logger } from '$lib/data/logger';
import { breathe } from '$lib/functions/breathe';

/** Pages displayed before and after the one shown. */
const PAGES_BEFORE = 2;
const PAGES_AFTER = 3;

/** How long a page may take before the spinner replaces the one shown, in ms. */
const SPINNER_DELAY = 300;

/** Pieces measured between two writes of a page table that is not complete. */
const PIECES_PER_SAVE = 10;

/** A page shown, and the offsets it holds: from `start` to `end`, excluded. */
export interface PagePlace {
  section: number;
  page: number;
  start: number;
  end: number;
  /** Whether the user turned to it, rather than the reader opening or laying the book out again. */
  isUser: boolean;
}

/** What is displayed: the pages from `first` to `last` of a section. */
interface PageWindow {
  section: number;
  first: number;
  last: number;
  /** The offset it starts at, and the one it ends at, past the last page. */
  from: number;
  to: number;
  text: SectionText;
}

export interface PagedLayout {
  geometry: PageGeometry;
  /** What the page tables are kept under, or undefined when they must not be. */
  key: string | undefined;
}

export interface PagedReaderOptions {
  bookId: number;
  /** The sections of the book, whole. They are never displayed: only copies are. */
  sections: Element[];
  /** Bookmark units of each section. */
  counts: number[];
  /** The element the pages are displayed in. Its parent shows one and hides the others. */
  display: HTMLElement;
  /** An element laid out as `display` is, out of sight, to measure pages in. */
  measure: HTMLElement;
  layout: PagedLayout;
  /** Called once the displayed elements are others. */
  onDisplay: () => void;
  /** Whether the displayed elements must be kept: the user selected something in them. */
  isHeld: () => boolean;
}

/** How long an image may keep a page waiting, in ms. */
const IMAGE_TIMEOUT = 5000;

/** Waits for the images of `content` to have a size. A broken one has one too. */
async function loadImages(content: ParentNode) {
  const images = Array.from(content.querySelectorAll('img'), (image) =>
    image.decode().catch(() => undefined)
  );

  if (images.length) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(resolve, IMAGE_TIMEOUT);
    });
    await Promise.race([Promise.all(images), timeout]);
    clearTimeout(timer);
  }
}

/** Ends what was being done for a layout that is no longer, or for a book that is closed. */
class Interrupted extends Error {
  constructor() {
    super('interrupted');
  }
}

/**
 * Shows a book one page at a time, with only a few pages displayed: those around the page shown, cut
 * from the whole section at page starts. The starts are found piece by piece, from the start of the
 * section.
 */
export class PagedReader implements PageManager, BookmarkManager {
  /** The page shown, each time it is another one or is laid out again. */
  readonly place$ = new Subject<PagePlace>();

  /** Whether the page asked for is taking time. */
  readonly isLoading$ = new Subject<boolean>();

  private readonly options: PagedReaderOptions;

  private layout: PagedLayout;

  private place: PagePlace | undefined;

  /** What a new layout must show: the place opened, or the start of the page turned to. */
  private anchor = { section: 0, offset: 0 };

  private displayed: PageWindow | undefined;

  private readonly texts = new Map<number, SectionText>();

  /** The page tables of the current layout, or what reads them from the cache. */
  private tables = new Map<number, PageTable>();

  private loading = new Map<number, Promise<void>>();

  private unsavedPieces = new Map<number, number>();

  private readonly ahead: MeasureAhead;

  /** Bookmark units before each section, and in total. */
  private readonly counts: number[] = [];

  /** The last move asked for: each starts where the one before ends. */
  private lastMove: Promise<void> = Promise.resolve();

  private lastMeasure: Promise<unknown> = Promise.resolve();

  private idleRequest: number | undefined;

  private isDestroyed = false;

  /** Changes with the layout: what was started before is for nothing. */
  private epoch = 0;

  /** Whether the elements are being laid out in another way than `layout`. */
  private isLayoutStale = false;

  /**
   * Sections whose breaks depend on where a window starts, which some styles cause. Their windows
   * start with the page shown.
   */
  private unstable = new Set<number>();

  constructor(options: PagedReaderOptions) {
    this.options = options;
    this.layout = options.layout;

    let total = 0;
    for (const count of options.counts) {
      this.counts.push(total);
      total += count;
    }
    this.counts.push(total);

    this.ahead = new MeasureAhead(options.sections.length, async (section) => {
      const table = await this.loadTable(section);
      if (!table.complete) {
        await this.extend(section);
      }
      return table.complete;
    });
  }

  get sections() {
    return this.options.sections;
  }

  /** Bookmark units in the book. */
  get charCount() {
    return this.counts[this.sections.length];
  }

  get currentPlace() {
    return this.place;
  }

  /** The whole text of a section. */
  textOf(section: number) {
    let text = this.texts.get(section);

    if (!text) {
      text = new SectionText(this.sections[section]);
      this.texts.set(section, text);
    }

    return text;
  }

  /** Bookmark units before a place. */
  countAt(section: number, offset: number) {
    return this.counts[section] + this.textOf(section).countBefore(offset);
  }

  /** Resolves once every page asked for until now is shown. */
  ready() {
    return this.lastMove;
  }

  /** Shows the page holding `offset`. */
  open(section: number, offset: number, isUser = false) {
    return this.move(async () => {
      await this.reach(section, offset);
      await this.show(section, offset, isUser);
      this.anchor = { section, offset };
    });
  }

  /** Shows the page holding the character of index `count` in the book. */
  openCount(count: number) {
    return this.move(async () => {
      // With the page table come the counts near the place.
      await this.loadTable(this.sectionOfCount(count));
      const { section, offset } = this.placeOfCount(count);
      await this.reach(section, offset);
      await this.show(section, offset, false);
      this.anchor = { section, offset };
    });
  }

  nextPage() {
    void this.move(async () => {
      if (!this.place) {
        return;
      }

      const { section, page } = this.place;
      const table = await this.reachPage(section, page + 1);

      if (page + 1 < table.starts.length) {
        await this.showPage(section, page + 1, true);
      } else if (section + 1 < this.sections.length) {
        await this.reachPage(section + 1, 0);
        await this.showPage(section + 1, 0, true);
      }
    });
  }

  prevPage() {
    void this.move(async () => {
      if (!this.place) {
        return;
      }

      const { section, page } = this.place;

      if (page > 0) {
        await this.showPage(section, page - 1, true);
      } else if (section > 0) {
        const table = await this.reachPage(section - 1, Infinity);
        await this.showPage(section - 1, table.starts.length - 1, true);
      }
    });
  }

  /** To call as soon as the elements take another layout. Nothing moves until `setLayout`. */
  invalidateLayout() {
    this.epoch += 1;
    this.isLayoutStale = true;
  }

  /** Lays the book out anew. The text on screen stays on screen. */
  setLayout(layout: PagedLayout) {
    this.invalidateLayout();
    const { epoch } = this;

    return this.move(async () => {
      if (epoch !== this.epoch) {
        return;
      }

      const { section, offset } = this.anchor;
      this.isLayoutStale = false;
      this.layout = layout;
      this.unstable = new Set();
      this.tables = new Map();
      this.loading = new Map();
      this.unsavedPieces = new Map();
      this.displayed = undefined;
      await this.reach(section, offset);
      await this.show(section, offset, false);
    });
  }

  destroy() {
    this.isDestroyed = true;
    this.epoch += 1;
    this.ahead.destroy();
    if (this.idleRequest !== undefined) {
      cancelIdleCallback(this.idleRequest);
    }
    this.place$.complete();
    this.isLoading$.complete();
  }

  // Places

  /** The place in the whole section a displayed point stands for. */
  toReference(point: DomPoint) {
    const offset = this.displayed?.text.offsetOf(point);

    return offset === undefined
      ? undefined
      : this.textOf(this.displayed!.section).pointAt(this.displayed!.from + offset);
  }

  /** The displayed part of ranges, each in a single text node, of the whole sections. */
  toDisplayed(ranges: Range[]) {
    const copies: Range[] = [];
    const pages = this.displayed;

    for (const range of pages ? ranges : []) {
      const { section, from, to, text } = pages!;
      const whole = this.textOf(section);

      if (this.sections[section].contains(range.startContainer)) {
        const start = whole.offsetOf({ node: range.startContainer, offset: range.startOffset });
        const end = whole.offsetOf({ node: range.endContainer, offset: range.endOffset });

        if (start !== undefined && end !== undefined && start < to && end > from) {
          const first = text.pointAt(Math.max(start, from) - from);
          const last = text.pointAt(Math.min(end, to) - from - 1);
          const copy = document.createRange();
          copy.setStart(first.node, first.offset);
          copy.setEnd(last.node, last.offset + 1);
          copies.push(copy);
        }
      }
    }

    return copies;
  }

  // Bookmarks

  formatBookmarkData(bookId: number): BooksDbBookmarkData {
    const exploredCharCount = this.place ? this.countAt(this.place.section, this.place.start) : 0;

    return {
      dataId: bookId,
      exploredCharCount,
      progress: this.charCount ? exploredCharCount / this.charCount : 0,
      lastBookmarkModified: new Date().getTime()
    };
  }

  scrollToBookmark({ exploredCharCount }: BooksDbBookmarkData) {
    void this.openCount(exploredCharCount ?? 0);
  }

  charCountAtRange(range: Range) {
    const { startContainer, startOffset } = range;
    const start = startContainer instanceof Text ? 0 : startOffset;
    const offset = this.displayed?.text.offsetOf({ node: startContainer, offset: start });

    return offset === undefined
      ? -1
      : this.countAt(this.displayed!.section, this.displayed!.from + offset);
  }

  /** The place of the character of index `count` in the book. At 0, the start of the book. */
  placeOfCount(count: number) {
    if (count <= 0) {
      return { section: 0, offset: 0 };
    }

    const section = this.sectionOfCount(count);
    return { section, offset: this.textOf(section).offsetOfCount(count - this.counts[section]) };
  }

  private sectionOfCount(count: number) {
    if (count <= 0) {
      return 0;
    }

    const section = this.sections.findIndex((_, i) => count < this.counts[i + 1]);
    return section === -1 ? this.sections.length - 1 : section;
  }

  // Moving

  /** `isQuiet` when the page shown stays the same: there is nothing to wait for. */
  private move(action: () => Promise<void>, isQuiet = false) {
    this.ahead.pause();
    const slow = setTimeout(() => this.isLoading$.next(!isQuiet), this.place ? SPINNER_DELAY : 0);
    const move = this.lastMove
      .then(() => (this.isDestroyed ? undefined : action()))
      .catch((error: any) => {
        if (!(error instanceof Interrupted)) {
          logger.error(`Cannot show the page: ${error.message}`);
        }
      })
      .finally(() => {
        clearTimeout(slow);
        if (this.lastMove === move && !this.isDestroyed) {
          this.isLoading$.next(false);
          // Once the page is painted.
          requestAnimationFrame(() => requestAnimationFrame(() => this.ahead.resume()));
        }
      });
    this.lastMove = move;

    return move;
  }

  /** The table of a section, once `loadTable` is done. */
  private tableOf(section: number) {
    return this.tables.get(section)!;
  }

  /** The table of a section, from the cache if it is there. */
  private async loadTable(section: number) {
    const { tables, loading } = this;
    const { key } = this.layout;

    if (!loading.has(section)) {
      const load = async () => {
        const text = this.textOf(section);
        const { length } = text;
        const saved =
          key === undefined ? undefined : await pageCache.load(this.options.bookId, key, section);
        const isUsable = saved?.starts[0] === 0 && saved.starts[saved.starts.length - 1] <= length;

        if (isUsable) {
          text.setKnownCounts(saved.starts, saved.counts);
        }
        tables.set(section, new PageTable(length, isUsable ? saved : undefined));
      };
      loading.set(section, load());
    }
    await loading.get(section);

    return tables.get(section)!;
  }

  /** Keeps a table once it is complete, and from time to time before. */
  private saveTable(section: number) {
    const { key } = this.layout;
    const table = this.tableOf(section);
    const unsaved = (this.unsavedPieces.get(section) ?? 0) + 1;
    const isDue = table.complete || unsaved >= PIECES_PER_SAVE;

    this.unsavedPieces.set(section, isDue ? 0 : unsaved);
    if (isDue && key !== undefined) {
      void pageCache.save(this.options.bookId, key, section, table.save());
    }
  }

  /** Measures a section until `isEnough`, or to its end. */
  private async measureUntil(section: number, isEnough: (table: PageTable) => boolean) {
    const table = await this.loadTable(section);

    while (!table.complete && !isEnough(table)) {
      await this.extend(section);
      // Turning back into a long chapter measures all of it: the spinner and the keys need a turn.
      await breathe();
    }

    return table;
  }

  /** Measures up to the page holding `offset`, and those displayed after it. */
  private reach(section: number, offset: number) {
    return this.measureUntil(section, (table) => {
      const page = table.pageAt(offset);
      return page !== undefined && page + PAGES_AFTER + 2 < table.starts.length;
    });
  }

  private reachPage(section: number, page: number) {
    return this.measureUntil(section, (table) => page + PAGES_AFTER + 2 < table.starts.length);
  }

  /** Throws if the layout is no longer that of `epoch`. */
  private checkEpoch(epoch: number) {
    if (epoch !== this.epoch || this.isLayoutStale) {
      throw new Interrupted();
    }
  }

  /** Measures the next pages of a section. One piece at a time: there is one place to do it. */
  private extend(section: number) {
    const { measure, sections } = this.options;
    const { epoch, layout } = this;

    const extending = this.lastMeasure.then(async () => {
      this.checkEpoch(epoch);
      const table = this.tables.get(section);
      if (!table || table.complete) {
        return;
      }

      performance.mark('ttu-measure');
      measure.id = sections[section].id;
      await extendTable(table, this.textOf(section), async (fragment) => {
        await loadImages(fragment);
        // Before anything is measured: the elements may be gone, or laid out in another way.
        this.checkEpoch(epoch);
        measure.replaceChildren(fragment);
        return findPageStarts(measure, new SectionText(measure), layout.geometry);
      });
      measure.replaceChildren();
      measure.removeAttribute('id');
      this.saveTable(section);
    });
    this.lastMeasure = extending.catch(() => undefined);

    return extending;
  }

  private show(section: number, offset: number, isUser: boolean) {
    return this.showPage(section, this.tableOf(section).pageAt(offset) ?? 0, isUser, offset);
  }

  /** Shows a page known, the one of `offset` if given. */
  private async showPage(section: number, page: number, isUser: boolean, offset?: number) {
    const pages = this.displayed;
    let shown = page;

    if (pages?.section !== section || page < pages.first || page > pages.last) {
      shown = await this.displayAround(section, page, offset);
    }

    const table = this.tableOf(section);
    this.place = {
      section,
      page: shown,
      start: table.starts[shown],
      end: table.endOf(shown),
      isUser
    };
    if (isUser) {
      this.anchor = { section, offset: this.place.start };
    }
    this.scrollToPlace();
    this.place$.next(this.place);
    this.ahead.setSection(section);
    this.prepareNeighbours();
  }

  /**
   * Displays the pages around `page`, and gives the page that holds `offset`; without one, the page
   * that starts where `page` does, for the text to go on from the page before. The pages displayed
   * are the true ones: if the table has others, because the layout changed without its knowing, it is
   * corrected.
   */
  private async displayAround(section: number, page: number, offset?: number): Promise<number> {
    const wanted = offset ?? this.tableOf(section).starts[page];
    const isFound = (found: number) =>
      offset !== undefined || this.tableOf(section).starts[found] === wanted;

    if (!this.unstable.has(section)) {
      if (await this.displayWindow(section, page, page - PAGES_BEFORE)) {
        return page;
      }

      logger.warn(`The pages of section ${section} have moved around page ${page}`);
      await this.reach(section, wanted);
      const corrected = this.tableOf(section).pageAt(wanted) ?? 0;
      if (
        isFound(corrected) &&
        (await this.displayWindow(section, corrected, corrected - PAGES_BEFORE))
      ) {
        return corrected;
      }
      this.unstable.add(section);
    }

    // The breaks depend on where the window starts: it starts with the page, and what it then shows
    // is taken for the pages.
    await this.reach(section, wanted);
    const table = this.tableOf(section);
    let first = table.pageAt(wanted) ?? 0;
    if (!isFound(first)) {
      first += 1;
      table.correct(first, [wanted], this.textOf(section));
    }
    await this.displayWindow(section, first, first);

    return offset === undefined ? first : (table.pageAt(wanted) ?? first);
  }

  /**
   * Displays the pages from `from` to a few after `page`. Says whether they are those of the table,
   * which otherwise takes them; or, for a trial, nothing changes.
   */
  private async displayWindow(section: number, page: number, from: number, isTrial = false) {
    const { epoch } = this;
    const { display, onDisplay, sections } = this.options;
    const text = this.textOf(section);
    const table = await this.reachPage(section, page);
    const { starts, complete } = table;

    // The last page cut is only there to end the one before, unless the section ends with it.
    const wanted = page + PAGES_AFTER;
    const isEnd = complete && wanted + 2 >= starts.length;
    const last = isEnd ? starts.length - 1 : Math.min(wanted, starts.length - 3);
    let first = Math.max(from, 0);
    // An empty page starts where the next one does: nothing can be cut there.
    while (first > 0 && starts[first] === starts[first + 1]) {
      first -= 1;
    }

    const start = starts[first];
    const end = isEnd ? text.length : starts[last + 2];
    const fragment = cutWindow(text, start, end);
    await loadImages(fragment);
    this.checkEpoch(epoch);

    const displayedBefore = Array.from(display.childNodes);
    display.id = sections[section].id;
    display.replaceChildren(fragment);
    const copy = new SectionText(display);
    const found = findPageStarts(display, copy, this.layout.geometry).map((at) => start + at);
    const trusted = isEnd ? found : found.slice(0, last + 2 - first);
    const isRight = trusted.join() === starts.slice(first, isEnd ? undefined : last + 2).join();

    if (!isRight && isTrial) {
      display.replaceChildren(...displayedBefore);
      this.scrollToPlace();
      return false;
    }

    if (!isRight) {
      // Without the page that is only there to end the one before.
      const pages = isEnd || trusted.length < 2 ? trusted : trusted.slice(0, -1);
      table.correct(first, pages, text);
      if (isEnd) {
        table.append([], text, true);
      }
    }

    this.displayed = {
      section,
      first,
      last: isRight ? last : Math.max(table.starts.length - (table.complete ? 1 : 2), first),
      from: start,
      to: end,
      text: copy
    };
    onDisplay();

    return isRight;
  }

  private scrollToPlace() {
    const { display } = this.options;
    const { vertical, stride } = this.layout.geometry;
    const screen = display.parentElement!;
    const position = (this.place!.page - this.displayed!.first) * stride;

    display.style.removeProperty('transform');
    screen.scrollTo({ [vertical ? 'top' : 'left']: position, behavior: 'instant' });

    // The last page of horizontal text in columns may have fewer of them: nothing to scroll to.
    if (!vertical && position - screen.scrollLeft > 1) {
      screen.scrollTo({ left: 0, behavior: 'instant' });
      display.style.transform = `translateX(${-position}px)`;
    }
  }

  /** Displays other pages around the one shown before the user needs them, when nothing else is on. */
  private prepareNeighbours() {
    if (this.idleRequest !== undefined || this.isDestroyed || !this.isNearEdge()) {
      return;
    }

    this.idleRequest = requestIdleCallback(() => {
      this.idleRequest = undefined;

      void this.move(async () => {
        // The user moved since: it is for the next time.
        if (this.place && this.isNearEdge() && !this.options.isHeld()) {
          const { section, page } = this.place;
          // The page being read must not change.
          if (await this.displayWindow(section, page, page - PAGES_BEFORE, true)) {
            this.scrollToPlace();
          } else {
            logger.warn(`The pages of section ${section} have moved around page ${page}`);
            this.unstable.add(section);
          }
        }
      }, true);
    });
  }

  private isNearEdge() {
    const { displayed: pages, place } = this;
    if (!pages || !place || this.unstable.has(pages.section)) {
      return false;
    }

    const table = this.tableOf(pages.section);
    const isStart = pages.first === 0;
    const isEnd = table.complete && pages.last === table.starts.length - 1;

    return (!isStart && place.page - pages.first < 1) || (!isEnd && pages.last - place.page < 1);
  }
}
