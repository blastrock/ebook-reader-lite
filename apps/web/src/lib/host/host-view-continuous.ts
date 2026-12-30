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

  isBeyondScreen(rect: DOMRect) {
    return this.verticalMode
      ? rect.right <= this.firstDimensionMargin
      : rect.top >= this.window.innerHeight - this.firstDimensionMargin;
  }
}
