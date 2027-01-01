/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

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
