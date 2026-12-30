/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import type { BehaviorSubject } from 'rxjs';
import type { HostView } from '$lib/host/host-view';

/** One section is laid out at a time, in pages: downwards for vertical text, else to the right. */
export class HostViewPaginated implements HostView {
  constructor(
    private scrollEl: HTMLElement,
    private contentEl: HTMLElement,
    private allSections: Element[],
    private sectionIndex$: BehaviorSubject<number>,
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

  isBeyondScreen(rect: DOMRect) {
    const screen = this.scrollEl.getBoundingClientRect();
    return this.verticalMode ? rect.top >= screen.bottom : rect.left >= screen.right;
  }
}
