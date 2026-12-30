/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

/** What searching needs from the open book, whichever way it is laid out. */
export interface HostView {
  /** Every top-level section of the book. In paginated mode they are detached copies. */
  sections(): ArrayLike<Element>;

  /** Index of the last section on screen. */
  currentSection(): number;

  /** The section as shown, if it is laid out. */
  liveSection(index: number): Element | undefined;

  /** Whether `rect` comes before what the screen shows. */
  isBeforeScreen(rect: DOMRect): boolean;

  /** Whether `rect` comes after what the screen shows. */
  isBeyondScreen(rect: DOMRect): boolean;

  /** Resolves once the current section is laid out: a page turn may be loading it. */
  ready(): Promise<void>;

  /** Lays the section out. The view may be another one afterwards: see `getHostView`. */
  showSection(index: number): Promise<void>;

  /** Brings `rect`, in a section laid out, on screen. */
  showRect(rect: DOMRect): void;

  scrollPosition(): number;

  scrollTo(position: number): void;
}

let currentView: HostView | undefined;

export function setHostView(view: HostView | undefined) {
  currentView = view;
}

export function getHostView() {
  return currentView;
}
