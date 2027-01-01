/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import type {
  DomPoint,
  SectionText
} from '$lib/components/book-reader/book-reader-paged/section-text';

export interface PageGeometry {
  /** Whether the pages follow each other downwards, as those of vertical text do. */
  vertical: boolean;
  /** Distance between the starts of two pages. */
  stride: number;
}

/** Not a full-width space, which is a character: it indents paragraphs. */
const BLANKS = ' \t\n\r';

function isBlank(text: string) {
  return [...text].every((character) => BLANKS.includes(character));
}

/** The last thing displayed before `offset`, as the node it is in. */
function contentBefore(text: SectionText, offset: number) {
  for (let index = text.atomIndexAt(offset); index >= 0; index -= 1) {
    const { node, start } = text.atoms[index];

    if (start < offset && !(node instanceof Text && isBlank(node.data.slice(0, offset - start)))) {
      return node;
    }
  }

  return undefined;
}

/**
 * A copy of the section from `from` to `to` that is laid out as in the whole section, when `from` is
 * the start of a page. The last page of the copy is not to be trusted: a paragraph cut by `to` ends
 * on it.
 */
export function cutWindow(text: SectionText, from: number, to: number) {
  const { root } = text;
  const start = text.pointAt(from);
  const end = text.pointAt(to);
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);

  const copy = range.cloneContents();
  let top: Node = copy;

  for (let node: Node | null = range.commonAncestorContainer; node !== root; ) {
    // The contents of a text node are already a copy of it.
    if (node instanceof Element) {
      const parent = node.cloneNode(false);
      parent.appendChild(top);
      top = parent;
    }
    node = node!.parentNode;
  }

  const fragment = document.createDocumentFragment();
  fragment.append(top);

  if (from > 0) {
    continueBlocks(root, start, contentBefore(text, from), fragment);
  }

  return fragment;
}

/** On a block that began on an earlier page: see `continuedRules`. */
export const CONTINUED_CLASS = 'ttu-continued';

/**
 * Puts a copy of the element before `original` before its copy, without content and not displayed:
 * `:first-child` and `+` then see what they do in the whole section.
 */
function standInForPrevious(original: Element, copy: Element) {
  const previous = original.previousElementSibling;

  if (previous) {
    const standIn = previous.cloneNode(false) as HTMLElement;
    standIn.removeAttribute('id');
    standIn.style?.setProperty('display', 'none', 'important');
    copy.before(standIn);
  }
}

/** What began on an earlier page does not begin again, and no margin is left above a page. */
function continueBlocks(
  root: Node,
  start: DomPoint,
  before: Node | undefined,
  fragment: DocumentFragment
) {
  const ancestors: Element[] = [];
  for (let node: Node | null = start.node; node && node !== root; node = node.parentNode) {
    if (node instanceof Element) {
      ancestors.unshift(node);
    }
  }

  // The first child at each level is the copy of the ancestor, which the range cuts.
  let copy: Element | null = fragment.firstElementChild;

  for (const ancestor of ancestors) {
    while (copy && copy.nodeName !== ancestor.nodeName) {
      copy = copy.nextElementSibling;
    }
    if (!(copy instanceof HTMLElement)) {
      return;
    }

    const isContinued = ancestor.contains(before ?? null);
    const reset = isContinued
      ? ['margin-block-start', 'padding-block-start', 'border-block-start-width', 'text-indent']
      : ['margin-block-start'];
    for (const property of reset) {
      copy.style.setProperty(property, '0', 'important');
    }
    if (isContinued) {
      copy.classList.add(CONTINUED_CLASS);
    }

    const next: Element | null = copy.firstElementChild;
    standInForPrevious(ancestor, copy);
    copy = next;
  }
}

/**
 * The offsets in `live` at which the pages of `contentEl`, laid out, start. A page with nothing to
 * read starts where the next one does.
 */
export function findPageStarts(
  contentEl: Element,
  live: SectionText,
  { vertical, stride }: PageGeometry
) {
  const box = contentEl.getBoundingClientRect();
  const origin = vertical ? box.top : box.left;
  const range = document.createRange();
  const starts = [0];

  const pageOf = (rect: DOMRect) =>
    Math.floor(((vertical ? rect.top : rect.left) - origin + 1) / stride);

  const pageOfCharacter = (node: Text, index: number) => {
    if (BLANKS.includes(node.data[index])) {
      return undefined;
    }
    range.setStart(node, index);
    range.setEnd(node, index + 1);
    const rect = range.getClientRects()[0];
    return rect && pageOf(rect);
  };

  const begin = (page: number, offset: number) => {
    while (starts.length <= page) {
      starts.push(offset);
    }
  };

  for (const { node, start, length } of live.atoms) {
    if (!(node instanceof Text)) {
      const rect = (node as Element).getClientRects()[0];
      if (rect) {
        begin(pageOf(rect), start);
      }
      continue;
    }

    let first = 0;
    let firstPage: number | undefined;
    while (first < length && (firstPage = pageOfCharacter(node, first)) === undefined) {
      first += 1;
    }
    if (firstPage === undefined) {
      continue;
    }
    begin(firstPage, start + first);

    let last = length - 1;
    let lastPage: number | undefined;
    while ((lastPage = pageOfCharacter(node, last)) === undefined) {
      last -= 1;
    }

    // The node runs over several pages: look for the first character of each.
    while (starts.length <= lastPage) {
      let low = first;
      let high = last;

      while (low < high) {
        const middle = Math.floor((low + high) / 2);
        let probe = middle;
        let page: number | undefined;
        while (probe < high && (page = pageOfCharacter(node, probe)) === undefined) {
          probe += 1;
        }
        if ((page ?? lastPage) >= starts.length) {
          high = middle;
        } else {
          low = probe + 1;
        }
      }

      while (low < last && pageOfCharacter(node, low) === undefined) {
        low += 1;
      }
      begin(pageOfCharacter(node, low)!, start + low);
      first = low;
    }
  }

  return starts;
}
