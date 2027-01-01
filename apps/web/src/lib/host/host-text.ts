/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import type { DomPoint } from '$lib/components/book-reader/book-reader-paged/section-text';
import { getParagraphNodes } from '$lib/components/book-reader/get-paragraph-nodes';

/** The text of an element without its furigana, and the text nodes it comes from. */
export interface TextMap {
  text: string;
  nodes: Text[];
  /** Where each node starts in `text`. */
  starts: number[];
}

/** A paragraph of a `TextMap`, as offsets in its text. */
export interface TextSpan {
  start: number;
  end: number;
}

/** What separates two paragraphs. By name: a detached element has no computed style. */
export const PARAGRAPH =
  'p, h1, h2, h3, h4, h5, h6, li, dt, dd, td, th, blockquote, figcaption, div';

export function isInRubyAnnotation(node: Node) {
  return !!node.parentElement?.closest('rt, rp');
}

export function mapText(root: Element): TextMap {
  const nodes = getParagraphNodes(root).filter(
    (node): node is Text => node.nodeType === Node.TEXT_NODE && !isInRubyAnnotation(node)
  );
  const starts: number[] = [];
  let text = '';

  for (const node of nodes) {
    starts.push(text.length);
    text += node.data;
  }

  return { text, nodes, starts };
}

/** The ranges of the text from `start` to `end`: one per text node, without furigana. */
export function rangesOf(map: TextMap, start: number, end: number) {
  const ranges: Range[] = [];

  map.nodes.forEach((node, i) => {
    const from = Math.max(start - map.starts[i], 0);
    const to = Math.min(end - map.starts[i], node.data.length);

    if (from < to) {
      const range = new Range();
      range.setStart(node, from);
      range.setEnd(node, to);
      ranges.push(range);
    }
  });

  return ranges;
}

/** The paragraphs of the text, in order: the runs of nodes in the same block. */
export function paragraphsOf(map: TextMap): TextSpan[] {
  const paragraphs: TextSpan[] = [];
  let lastBlock: Element | null | undefined;

  map.nodes.forEach((node, i) => {
    const block = node.parentElement?.closest(PARAGRAPH) ?? null;
    const end = map.starts[i] + node.data.length;

    if (paragraphs.length && block === lastBlock) {
      paragraphs[paragraphs.length - 1].end = end;
    } else {
      paragraphs.push({ start: map.starts[i], end });
    }
    lastBlock = block;
  });

  return paragraphs;
}

/** Offset in the text of the first character at `point` or after it. */
export function offsetOfPoint(map: TextMap, { node, offset }: DomPoint) {
  const index = map.nodes.indexOf(node as Text);
  if (index !== -1) {
    return map.starts[index] + offset;
  }

  const range = document.createRange();
  range.setStart(node, offset);
  const next = map.nodes.findIndex((text) => range.comparePoint(text, 0) >= 0);

  return next === -1 ? map.text.length : map.starts[next];
}

/**
 * The place of the first character of `map` whose rectangle passes `test`, as do all those after it,
 * or the end of `root` if none does. What is not displayed has no place: the next displayed
 * character stands for it.
 */
export function firstPlaced(
  root: Element,
  map: TextMap,
  test: (rect: DOMRect) => boolean
): DomPoint {
  const passes = (offset: number, limit: number) => {
    for (let i = offset; i < limit; i += 1) {
      const rect = rangesOf(map, i, i + 1)[0]?.getClientRects()[0];
      if (rect) {
        return test(rect);
      }
    }
    return true;
  };

  let low = 0;
  let high = map.text.length;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (passes(middle, high)) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }

  const range = rangesOf(map, low, low + 1)[0];

  return range
    ? { node: range.startContainer, offset: range.startOffset }
    : { node: root, offset: root.childNodes.length };
}
