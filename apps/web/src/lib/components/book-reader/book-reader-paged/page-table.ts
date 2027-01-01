/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { cutWindow } from '$lib/components/book-reader/book-reader-paged/page-window';
import {
  lastIndexWhere,
  type SectionText
} from '$lib/components/book-reader/book-reader-paged/section-text';
import { PARAGRAPH } from '$lib/host/host-text';

/** A page table as it is stored. */
export interface SavedPageTable {
  starts: Uint32Array;
  /** Bookmark units of the section before each page. */
  counts: Uint32Array;
  complete: boolean;
}

/** Lays a fragment out as pages, out of sight, and gives the offsets in it at which they start. */
export type Measure = (fragment: DocumentFragment) => Promise<number[]>;

/** Pages measured at a time: few, for the reader does nothing else meanwhile. */
const PIECE_PAGES = 4;

/** Characters of a page while none has been measured. */
const DEFAULT_PAGE = 400;

/** The offsets at which the pages of a section start, as far as they are known. */
export class PageTable {
  private known: number[];

  private knownCounts: number[];

  private isComplete: boolean;

  constructor(
    /** The length of the section. */
    readonly length: number,
    saved?: SavedPageTable
  ) {
    this.known = saved ? Array.from(saved.starts) : [0];
    this.knownCounts = saved ? Array.from(saved.counts) : [0];
    this.isComplete = !!saved?.complete;
  }

  get starts(): readonly number[] {
    return this.known;
  }

  /** Bookmark units of the section before each page. */
  get counts(): readonly number[] {
    return this.knownCounts;
  }

  /** Whether every page is known. Otherwise the end of the last one is not. */
  get complete() {
    return this.isComplete;
  }

  /** The page holding `offset`, or undefined while its end is not known. */
  pageAt(offset: number) {
    const page = lastIndexWhere(this.known.length, (i) => this.known[i] <= Math.max(offset, 0));

    return page === this.known.length - 1 && !this.isComplete ? undefined : page;
  }

  /** Where `page` ends. */
  endOf(page: number) {
    return this.known[page + 1] ?? this.length;
  }

  /** Adds pages, which start at these places of the section. */
  append(starts: number[], text: SectionText, complete: boolean) {
    this.known.push(...starts);
    this.knownCounts.push(...starts.map((start) => text.countBefore(start)));
    this.isComplete = complete;
  }

  /** Takes `starts` for the pages from `page` on. Those after them are to be measured again. */
  correct(page: number, starts: number[], text: SectionText) {
    this.known.length = page;
    this.knownCounts.length = page;
    this.append(starts, text, false);
  }

  save(): SavedPageTable {
    return {
      starts: Uint32Array.from(this.known),
      counts: Uint32Array.from(this.knownCounts),
      complete: this.isComplete
    };
  }
}

/** The end of the paragraph holding `offset`, if it is at most `limit` characters further. */
function endOfParagraph(text: SectionText, offset: number, limit: number) {
  const first = text.atomIndexAt(offset);
  const block = text.atoms[first].node.parentElement?.closest(PARAGRAPH);

  for (let index = first + 1; index < text.atoms.length; index += 1) {
    const { node, start } = text.atoms[index];

    if (start - offset > limit) {
      return undefined;
    }
    if (node.parentElement?.closest(PARAGRAPH) !== block) {
      return start;
    }
  }

  return text.length - offset > limit ? undefined : text.length;
}

/** Adds the next few pages to a table that is not complete. */
export async function extendTable(table: PageTable, text: SectionText, measure: Measure) {
  const from = table.starts[table.starts.length - 1];
  const average = table.starts.length > 1 ? from / (table.starts.length - 1) : DEFAULT_PAGE;
  let size = Math.ceil(PIECE_PAGES * Math.max(average, 1));

  for (;;) {
    const target = from + size;
    const paragraphEnd = target < text.length ? endOfParagraph(text, target, size) : text.length;
    const to = paragraphEnd ?? target;
    const starts = (await measure(cutWindow(text, from, to))).map((start) => from + start);

    if (table.starts[table.starts.length - 1] !== from) {
      // The table was corrected meanwhile: this is not what follows it any more.
      return;
    }

    if (to >= text.length) {
      table.append(starts.slice(1), text, true);
      return;
    }

    // The end of the last page is unknown: the next piece starts with it. When a paragraph is cut,
    // its last lines may have moved too, and the page before is the last one to trust.
    const known = starts.slice(1, paragraphEnd === undefined ? -1 : undefined);

    if (known.length && known[known.length - 1] > from) {
      table.append(known, text, false);
      return;
    }

    size *= 2;
  }
}
