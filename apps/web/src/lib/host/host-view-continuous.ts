/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import type { HostView } from '$lib/host/host-view';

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

  currentSection() {
    const { children } = this.contentEl;

    for (let index = children.length - 1; index > 0; index -= 1) {
      if (!this.isBeyondScreen(children[index].getBoundingClientRect())) {
        return index;
      }
    }

    return 0;
  }

  liveSection(index: number) {
    return this.contentEl.children[index];
  }

  isBeforeScreen(rect: DOMRect) {
    return this.verticalMode
      ? rect.left >= this.window.innerWidth - this.firstDimensionMargin
      : rect.bottom <= this.firstDimensionMargin;
  }

  isBeyondScreen(rect: DOMRect) {
    return this.verticalMode
      ? rect.right <= this.firstDimensionMargin
      : rect.top >= this.window.innerHeight - this.firstDimensionMargin;
  }

  async ready() {
    // The whole book is laid out.
  }

  async showSection() {
    // As is every section.
  }

  /** In the middle of the screen. */
  showRect(rect: DOMRect) {
    this.scrollTo(
      this.scrollPosition() +
        (this.verticalMode
          ? rect.left + (rect.width - this.window.innerWidth) / 2
          : rect.top + (rect.height - this.window.innerHeight) / 2)
    );
  }

  scrollPosition() {
    return this.verticalMode ? this.window.scrollX : this.window.scrollY;
  }

  scrollTo(position: number) {
    this.window.scrollTo({ [this.verticalMode ? 'left' : 'top']: position, behavior: 'instant' });
  }
}
