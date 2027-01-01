/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import type { PagedReader } from '$lib/components/book-reader/book-reader-paged/paged-reader';
import type { DomPoint } from '$lib/components/book-reader/book-reader-paged/section-text';
import type { HostView, VisibleSpan } from '$lib/host/host-view';

interface PageMark {
  section: number;
  offset: number;
}

/** A page of the book, of which only a few are displayed. */
export class HostViewPaged implements HostView {
  constructor(private reader: PagedReader) {}

  sections() {
    return this.reader.sections;
  }

  ready() {
    return this.reader.ready();
  }

  visible(): VisibleSpan {
    const { section, start, end } = this.reader.currentPlace ?? { section: 0, start: 0, end: 0 };
    const text = this.reader.textOf(section);

    return { section, start: text.pointAt(start), end: text.pointAt(end) };
  }

  /** As the user would, so that the page stays shown when the screen turns. */
  async show(section: number, point: DomPoint) {
    await this.reader.open(section, this.reader.textOf(section).offsetOf(point) ?? 0, true);
  }

  toReference(point: DomPoint) {
    return this.reader.toReference(point);
  }

  toDisplayed(ranges: Range[]) {
    return this.reader.toDisplayed(ranges);
  }

  mark(): PageMark {
    const { section, start } = this.reader.currentPlace ?? { section: 0, start: 0 };
    return { section, offset: start };
  }

  async returnTo({ section, offset }: PageMark) {
    await this.reader.open(section, offset, true);
  }
}
