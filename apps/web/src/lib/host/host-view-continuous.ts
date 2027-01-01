/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import type { DomPoint } from '$lib/components/book-reader/book-reader-paged/section-text';
import { nextFrame } from '$lib/functions/next-frame';
import { firstPlaced, mapText } from '$lib/host/host-text';
import type { HostView, VisibleSpan } from '$lib/host/host-view';

interface ScrollMark {
  scrollPosition: number;
  width: number;
  height: number;
  section: number;
  start: DomPoint;
}

/** The whole book is laid out: leftwards for vertical text, else downwards. */
export class HostViewContinuous implements HostView {
  constructor(
    private contentEl: HTMLElement,
    private verticalMode: boolean,
    private firstDimensionMargin: number,
    private window: Window
  ) {}

  sections() {
    return this.contentEl.children;
  }

  async ready() {
    // The whole book is laid out.
  }

  /** In the last section on screen. */
  visible(): VisibleSpan {
    const section = this.currentSection();
    const element = this.contentEl.children[section];
    const map = mapText(element);

    return {
      section,
      start: firstPlaced(element, map, (rect) => !this.isBeforeScreen(rect)),
      end: firstPlaced(element, map, (rect) => this.isBeyondScreen(rect))
    };
  }

  /** In the middle of the screen. */
  async show(_section: number, { node, offset }: DomPoint) {
    const range = document.createRange();
    range.setStart(node, offset);
    range.setEnd(node, Math.min(offset + 1, node.nodeValue?.length ?? node.childNodes.length));
    const rect = range.getClientRects()[0];

    if (rect) {
      this.scrollTo(
        this.scrollPosition() +
          (this.verticalMode
            ? rect.left + (rect.width - this.window.innerWidth) / 2
            : rect.top + (rect.height - this.window.innerHeight) / 2)
      );
    }
  }

  toReference(point: DomPoint) {
    return point;
  }

  toDisplayed(ranges: Range[]) {
    return ranges;
  }

  mark(): ScrollMark {
    const { section, start } = this.visible();

    return {
      scrollPosition: this.scrollPosition(),
      width: this.window.innerWidth,
      height: this.window.innerHeight,
      section,
      start
    };
  }

  async returnTo({ scrollPosition, width, height, section, start }: ScrollMark) {
    if (width !== this.window.innerWidth || height !== this.window.innerHeight) {
      await this.show(section, start);
      return;
    }

    this.scrollTo(scrollPosition);
    // A page turn still being animated moves the page a little further: once more, now it is over.
    await nextFrame();
    this.scrollTo(scrollPosition);
  }

  private currentSection() {
    const { children } = this.contentEl;

    for (let index = children.length - 1; index > 0; index -= 1) {
      if (!this.isBeyondScreen(children[index].getBoundingClientRect())) {
        return index;
      }
    }

    return 0;
  }

  private isBeforeScreen(rect: DOMRect) {
    return this.verticalMode
      ? rect.left >= this.window.innerWidth - this.firstDimensionMargin
      : rect.bottom <= this.firstDimensionMargin;
  }

  private isBeyondScreen(rect: DOMRect) {
    return this.verticalMode
      ? rect.right <= this.firstDimensionMargin
      : rect.top >= this.window.innerHeight - this.firstDimensionMargin;
  }

  private scrollPosition() {
    return this.verticalMode ? this.window.scrollX : this.window.scrollY;
  }

  private scrollTo(position: number) {
    this.window.scrollTo({ [this.verticalMode ? 'left' : 'top']: position, behavior: 'instant' });
  }
}
