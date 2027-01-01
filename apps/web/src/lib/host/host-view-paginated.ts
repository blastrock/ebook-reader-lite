/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { take, type BehaviorSubject, type Observable } from 'rxjs';
import type { PageManagerPaginated } from '$lib/components/book-reader/book-reader-paginated/page-manager-paginated';
import type { DomPoint } from '$lib/components/book-reader/book-reader-paged/section-text';
import { getHostView, type HostView, type VisibleSpan } from '$lib/host/host-view';
import { firstPlaced, mapText } from '$lib/host/host-text';
import { nextFrame } from '$lib/functions/next-frame';

/** The node at the same place in another copy of a section. */
function counterpart(node: Node, from: Node, to: Node) {
  const path: number[] = [];
  for (let at = node; at !== from; at = at.parentNode!) {
    if (!at.parentNode) {
      return undefined;
    }
    path.unshift(Array.prototype.indexOf.call(at.parentNode.childNodes, at));
  }

  return path.reduce<Node | undefined>((at, index) => at?.childNodes[index], to);
}

interface PageMark {
  section: number;
  scrollPosition: number;
  width: number;
  height: number;
  start: DomPoint;
}

/** One section is laid out at a time, in pages: downwards for vertical text, else to the right. */
export class HostViewPaginated implements HostView {
  constructor(
    private scrollEl: HTMLElement,
    private contentEl: HTMLElement,
    private allSections: Element[],
    private sectionIndex$: BehaviorSubject<number>,
    private sectionReady$: Observable<unknown>,
    /** Whether the current section is laid out, rather than on its way. */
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

  private currentSection() {
    return this.sectionIndex$.getValue();
  }

  visible(): VisibleSpan {
    const section = this.currentSection();
    if (section >= this.allSections.length) {
      // ttu goes past the last section for a position at the end of the book.
      const last = this.allSections[this.allSections.length - 1];
      const end = { node: last, offset: last.childNodes.length };
      return { section: this.allSections.length - 1, start: end, end };
    }

    const map = mapText(this.contentEl);
    const place = (test: (rect: DOMRect) => boolean) =>
      this.toReference(firstPlaced(this.contentEl, map, test))!;

    return {
      section,
      start: place((rect) => !this.isBeforeScreen(rect)),
      end: place((rect) => this.isBeyondScreen(rect))
    };
  }

  toReference({ node, offset }: DomPoint) {
    const section = this.allSections[this.currentSection()];
    if (node === this.contentEl) {
      return { node: section, offset: section.childNodes.length };
    }

    const reference = counterpart(node, this.contentEl, section);
    return reference && { node: reference, offset };
  }

  toDisplayed(ranges: Range[]) {
    return ranges.flatMap((range) => {
      const node = counterpart(
        range.startContainer,
        this.allSections[this.currentSection()],
        this.contentEl
      );
      if (!node) {
        return [];
      }
      const displayed = document.createRange();
      displayed.setStart(node, range.startOffset);
      displayed.setEnd(node, range.endOffset);
      return [displayed];
    });
  }

  async show(section: number, { node, offset }: DomPoint) {
    await this.showSection(section);

    const view = getHostView() as HostViewPaginated;
    const range = document.createRange();
    range.setStart(node, offset);
    range.setEnd(node, offset + 1);
    const rect = view.toDisplayed([range])[0]?.getClientRects()[0];

    if (rect) {
      view.showRect(rect);
    }
  }

  mark(): PageMark {
    const { section, start } = this.visible();
    return {
      section,
      scrollPosition: this.scrollPosition(),
      width: window.innerWidth,
      height: window.innerHeight,
      start
    };
  }

  async returnTo({ section, scrollPosition, width, height, start }: PageMark) {
    if (width !== window.innerWidth || height !== window.innerHeight) {
      await this.show(section, start);
      return;
    }

    await this.showSection(section);
    (getHostView() as HostViewPaginated).scrollTo(scrollPosition);
    await nextFrame();
    (getHostView() as HostViewPaginated).scrollTo(scrollPosition);
  }

  private isBeforeScreen(rect: DOMRect) {
    const screen = this.scrollEl.getBoundingClientRect();
    return this.verticalMode ? rect.bottom <= screen.top : rect.right <= screen.left;
  }

  private isBeyondScreen(rect: DOMRect) {
    const screen = this.scrollEl.getBoundingClientRect();
    return this.verticalMode ? rect.top >= screen.bottom : rect.left >= screen.right;
  }

  async ready() {
    while (!this.isReady()) {
      await new Promise<void>((resolve) => {
        this.sectionReady$.pipe(take(1)).subscribe(() => resolve());
      });
    }
  }

  /** Never while another section loads: ttu would take the one loaded first for the one asked for. */
  private async showSection(index: number) {
    await this.ready();

    while (index !== this.currentSection()) {
      this.sectionIndex$.next(index);
      // Before the section is laid out: ttu measures its paragraphs from this position.
      this.pageManager.scrollTo(0, false);
      await this.ready();
    }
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

  private scrollPosition() {
    return this.virtualScrollPos$.getValue();
  }

  /** As the user would, so that the page stays shown when the screen turns. */
  scrollTo(position: number) {
    this.pageManager.scrollTo(position, true);
  }
}
