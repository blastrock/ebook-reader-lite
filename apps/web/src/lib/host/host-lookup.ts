/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import type { DomPoint } from '$lib/components/book-reader/book-reader-paged/section-text';
import { registerHostCommand, sendToHost } from '$lib/host/host-bridge';
import { clearHighlight, setHighlight } from '$lib/host/host-highlights';
import { positionAt } from '$lib/host/host-position';
import {
  isInRubyAnnotation,
  mapText,
  PARAGRAPH,
  rangesOf,
  type TextMap
} from '$lib/host/host-text';
import { getHostView } from '$lib/host/host-view';

/** Name of the looked-up word's highlight, coloured by `host-styles.ts`. */
export const HIGHLIGHT_NAME = 'ttu-host-lookup';

let lastParagraph: TextMap | undefined;
let lastParagraphElement: Element | undefined;

function findParagraph(node: Node): Element | undefined {
  let element: Element | null = node instanceof Element ? node : node.parentElement;

  const paragraph = element?.closest('p');
  if (paragraph) {
    return paragraph;
  }

  // A detached element has no computed style.
  if (element && !element.isConnected) {
    return element.closest(PARAGRAPH) ?? undefined;
  }

  while (element && !element.classList.contains('book-content')) {
    const { display } = getComputedStyle(element);
    if (!display.startsWith('inline') && !display.startsWith('ruby')) {
      return element;
    }
    element = element.parentElement;
  }

  return undefined;
}

function caretFromPoint(x: number, y: number) {
  const range = document.caretRangeFromPoint(x, y);

  if (!range || range.startContainer.nodeType !== Node.TEXT_NODE) {
    return undefined;
  }

  const node = range.startContainer as Text;
  let offset = range.startOffset;

  // The caret lands *after* a character when its second half is tapped.
  if (offset > 0) {
    const previous = new Range();
    previous.setStart(node, offset - 1);
    previous.setEnd(node, offset);

    const box = previous.getBoundingClientRect();
    if (box.left <= x && box.right >= x && box.top <= y && box.bottom >= y) {
      offset -= 1;
    }
  }

  return { node, offset };
}

/**
 * The paragraph of `displayed`, whole, and the place in it. What is displayed may be a part of it: a
 * copy, with the same elements around each text.
 */
function findWholeParagraph(displayed: DomPoint) {
  const paragraph = findParagraph(displayed.node);
  const point = getHostView()?.toReference(displayed);

  if (!paragraph || !point) {
    return undefined;
  }

  let whole: Node | null = point.node;
  for (let node: Node | null = displayed.node; node && node !== paragraph; node = node.parentNode) {
    whole = whole?.parentNode ?? null;
  }

  return whole instanceof Element ? { paragraph: whole, point } : undefined;
}

function dismiss(x: number, y: number) {
  lastParagraph = undefined;
  lastParagraphElement = undefined;
  sendToHost('tap', { text: '', offset: -1, x, y, position: -1 });
}

function onClick(event: MouseEvent) {
  const { target } = event;

  if (!(target instanceof Element) || !target.closest('.book-content')) {
    return;
  }

  const x = Math.round(event.clientX);
  const y = Math.round(event.clientY);
  const selection = window.getSelection();

  if ((selection && !selection.isCollapsed) || target.classList.contains('book-content')) {
    dismiss(x, y);
    return;
  }

  const caret = caretFromPoint(event.clientX, event.clientY);
  const found = caret && findWholeParagraph(caret);

  if (!caret || !found) {
    dismiss(x, y);
    return;
  }

  const { paragraph, point } = found;
  const map = mapText(paragraph);
  const nodeIndex = map.nodes.indexOf(point.node as Text);
  const offset = nodeIndex === -1 ? -1 : map.starts[nodeIndex] + point.offset;

  if (offset < 0 || offset >= map.text.length) {
    dismiss(x, y);
    return;
  }

  lastParagraph = map;
  lastParagraphElement = paragraph;
  sendToHost('tap', {
    text: map.text,
    offset,
    x,
    y,
    position: positionAt(caret.node, caret.offset)
  });
}

/**
 * Highlights part of the last tapped paragraph. It is not selected: Android keeps the taps made
 * inside a selection for itself.
 */
function highlight({ start, length }: Record<string, unknown>) {
  if (!lastParagraph || typeof start !== 'number' || typeof length !== 'number') {
    return;
  }

  setHighlight(HIGHLIGHT_NAME, rangesOf(lastParagraph, start, start + length));
}

function clearSelection() {
  clearHighlight(HIGHLIGHT_NAME);

  const selection = window.getSelection();

  if (selection && !selection.isCollapsed) {
    selection.removeAllRanges();
  }
}

function getSelectedText() {
  const selection = window.getSelection();

  if (!selection || selection.isCollapsed || !selection.rangeCount) {
    return '';
  }

  const fragment = selection.getRangeAt(0).cloneContents();
  fragment.querySelectorAll('rt, rp').forEach((element) => element.remove());

  return (fragment.textContent ?? '').trim();
}

/** The paragraph's text with each furigana written `(reading)` after its kanji. */
function annotatedText(paragraph: Element) {
  const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
  let text = '';

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (parent?.closest('rp')) {
      continue;
    }

    text += parent?.closest('rt') ? `(${(node as Text).data})` : (node as Text).data;
  }

  return text;
}

/**
 * Up to `count` paragraphs before `paragraph`, oldest first, never leaving its
 * book section.
 */
function previousParagraphs(paragraph: Element, count: number) {
  const root =
    paragraph.closest('.ttu-book-html-wrapper') ??
    Array.from(getHostView()?.sections() ?? []).find((section) => section.contains(paragraph));
  const found: Element[] = [];

  if (!root || count <= 0) {
    return found;
  }

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  walker.currentNode = paragraph;

  for (
    let node = walker.previousNode();
    node && found.length < count;
    node = walker.previousNode()
  ) {
    if (isInRubyAnnotation(node) || !(node as Text).data.trim()) {
      continue;
    }

    const previous = findParagraph(node);
    if (
      previous &&
      previous !== paragraph &&
      !paragraph.contains(previous) &&
      !found.includes(previous)
    ) {
      found.push(previous);
    }
  }

  return found.reverse();
}

function getContext({ paragraphs }: Record<string, unknown>) {
  if (!lastParagraphElement) {
    return [];
  }

  const count = typeof paragraphs === 'number' ? paragraphs : 0;

  return [...previousParagraphs(lastParagraphElement, count), lastParagraphElement].map(
    annotatedText
  );
}

export function initHostLookup() {
  document.addEventListener('click', onClick, true);

  registerHostCommand('highlight', highlight);
  registerHostCommand('clearSelection', clearSelection);
  registerHostCommand('getSelectedText', getSelectedText);
  registerHostCommand('getContext', getContext);
}
