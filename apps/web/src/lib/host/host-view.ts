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

  /** Whether `rect` comes after what the screen shows. */
  isBeyondScreen(rect: DOMRect): boolean;
}

let currentView: HostView | undefined;

export function setHostView(view: HostView | undefined) {
  currentView = view;
}

export function getHostView() {
  return currentView;
}
