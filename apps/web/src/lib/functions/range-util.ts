/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

export function createRange(node: Node, startOffset = 0, endOffset = 0) {
  const range = new Range();
  range.setStart(node, startOffset);
  range.setEnd(node, endOffset);

  return range;
}

export function getNodeBoundingRect(document: Document, node: Node) {
  const range = document.createRange();
  range.selectNode(node);
  return range.getBoundingClientRect();
}

export function pulseElement(
  element: HTMLElement | undefined | null,
  action: 'add' | 'remove',
  duration: number,
  timeout = 0
) {
  if (!element) {
    return;
  }

  const cssClass = `animate-[pulse_${duration}s_cubic-bezier(0.4,0,0.6,1)_${
    timeout ? '1' : 'infinite'
  }]`;

  element.classList[action](cssClass);

  if (timeout) {
    setTimeout(() => element.classList.remove(cssClass), timeout);
  }
}
