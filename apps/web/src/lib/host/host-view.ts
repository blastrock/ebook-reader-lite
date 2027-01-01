/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import type { DomPoint } from '$lib/components/book-reader/book-reader-paged/section-text';

/** What the screen shows: from `start` to `end`, excluded, in one section. */
export interface VisibleSpan {
  section: number;
  start: DomPoint;
  end: DomPoint;
}

/**
 * What the host needs from the open book, whichever way it is laid out. Places are points of
 * `sections()`, the whole text: what is displayed may be a copy of a part of it.
 */
export interface HostView {
  /** Every top-level section of the book, whole. They may be detached. */
  sections(): ArrayLike<Element>;

  /** Resolves once the page asked for is shown: a page turn may be loading it. */
  ready(): Promise<void>;

  visible(): VisibleSpan;

  /** Brings a place on screen. The view may be another one afterwards: see `getHostView`. */
  show(section: number, point: DomPoint): Promise<void>;

  /** The place a displayed point stands for. */
  toReference(point: DomPoint): DomPoint | undefined;

  /** The displayed part of ranges of `sections()`. */
  toDisplayed(ranges: Range[]): Range[];

  /** Where the reader is, for `returnTo`. */
  mark(): unknown;

  /** Goes back exactly to a mark, or to the same text if the size has changed since. */
  returnTo(mark: unknown): Promise<void>;
}

let currentView: HostView | undefined;

let waiting: ((view: HostView) => void)[] = [];

export function setHostView(view: HostView | undefined) {
  currentView = view;

  if (view) {
    waiting.forEach((resolve) => resolve(view));
    waiting = [];
  }
}

/** Resolves once another book than the one open, if any, is laid out. */
export function nextHostView() {
  return new Promise<HostView>((resolve) => {
    waiting.push(resolve);
  });
}

export function getHostView() {
  return currentView;
}
