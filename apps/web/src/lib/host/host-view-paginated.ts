/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { take, type BehaviorSubject, type Observable } from 'rxjs';
import type { PageManagerPaginated } from '$lib/components/book-reader/book-reader-paginated/page-manager-paginated';
import type { HostView } from '$lib/host/host-view';

/** One section is laid out at a time, in pages: downwards for vertical text, else to the right. */
export class HostViewPaginated implements HostView {
  constructor(
    private scrollEl: HTMLElement,
    private contentEl: HTMLElement,
    private allSections: Element[],
    private sectionIndex$: BehaviorSubject<number>,
    private sectionReady$: Observable<unknown>,
    /** Whether the current section is laid out. */
    private isReady: () => boolean,
    private virtualScrollPos$: BehaviorSubject<number>,
    private pageManager: PageManagerPaginated,
    /** Distance between the starts of two pages. */
    private pageStride: number,
    private verticalMode: boolean
  ) {}

  sections() {
    return this.allSections;
  }

  currentSection() {
    return this.sectionIndex$.getValue();
  }

  liveSection(index: number) {
    return index === this.currentSection() ? this.contentEl : undefined;
  }

  isBeforeScreen(rect: DOMRect) {
    const screen = this.scrollEl.getBoundingClientRect();
    return this.verticalMode ? rect.bottom <= screen.top : rect.right <= screen.left;
  }

  isBeyondScreen(rect: DOMRect) {
    const screen = this.scrollEl.getBoundingClientRect();
    return this.verticalMode ? rect.top >= screen.bottom : rect.left >= screen.right;
  }

  async showSection(index: number) {
    const isCurrent = index === this.currentSection();

    if (isCurrent && this.isReady()) {
      return;
    }

    const ready = new Promise<void>((resolve) => {
      this.sectionReady$.pipe(take(1)).subscribe(() => resolve());
    });

    if (!isCurrent) {
      this.sectionIndex$.next(index);
      // Before the section is laid out: ttu measures its paragraphs from this position.
      this.pageManager.scrollTo(0, false);
    }
    await ready;
  }

  /**
   * By where it is rather than by counting characters, as ttu does for a bookmark: a paragraph may be
   * longer than a page.
   */
  showRect(rect: DOMRect) {
    const screen = this.scrollEl.getBoundingClientRect();
    const middle = this.verticalMode
      ? rect.top + rect.height / 2 - screen.top
      : rect.left + rect.width / 2 - screen.left;
    const page = Math.floor((middle + this.scrollPosition()) / this.pageStride);

    this.scrollTo(Math.max(0, page) * this.pageStride);
  }

  scrollPosition() {
    return this.virtualScrollPos$.getValue();
  }

  /** As the user would, so that the page stays shown when the screen turns. */
  scrollTo(position: number) {
    this.pageManager.scrollTo(position, true);
  }
}
