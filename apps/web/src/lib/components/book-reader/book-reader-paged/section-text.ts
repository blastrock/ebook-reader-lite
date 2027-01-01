/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { getCharacterCount } from '$lib/functions/get-character-count';

/** A place in the DOM, as in a `Range`. */
export interface DomPoint {
  node: Node;
  offset: number;
}

/** A text node, or an element standing for one character. */
interface Atom {
  node: Node;
  start: number;
  length: number;
}

const SINGLE = new Set(['IMG', 'SVG', 'BR', 'HR']);

/** Furigana, and the label the reader adds to a blurred image. */
const SKIPPED = 'rt, rp, .spoiler-label';

function isText(node: Node): node is Text {
  return node.nodeType === Node.TEXT_NODE;
}

function collectAtoms(node: Node, atoms: Atom[], start: number) {
  let end = start;

  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (isText(child)) {
      atoms.push({ node: child, start: end, length: child.length });
      end += child.length;
    } else if (child instanceof Element && !child.matches(SKIPPED)) {
      if (SINGLE.has(child.nodeName.toUpperCase())) {
        atoms.push({ node: child, start: end, length: 1 });
        end += 1;
      } else {
        end = collectAtoms(child, atoms, end);
      }
    }
  }

  return end;
}

/** Index of the last item for which `test` is true, those before it passing too, or -1. */
export function lastIndexWhere(length: number, test: (index: number) => boolean) {
  let low = -1;
  let high = length - 1;

  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (test(middle)) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }

  return low;
}

/**
 * The places of a section as offsets: characters of its text without furigana, each image, rule and
 * line break counting for one. The section must not change while this is used.
 */
export class SectionText {
  readonly length: number;

  readonly atoms: readonly Atom[];

  /** Bookmark units before each atom, and in total. */
  private counts: number[] | undefined;

  constructor(readonly root: ParentNode & Node) {
    const atoms: Atom[] = [];

    this.length = collectAtoms(root, atoms, 0);
    this.atoms = atoms;
  }

  /** Bookmark units in the section. */
  get count() {
    return this.countsBefore()[this.atoms.length];
  }

  /** The start of the character at `offset`, or the end of the section. */
  pointAt(offset: number): DomPoint {
    const atom = this.atoms[this.atomIndexAt(offset)];

    if (!atom || offset >= this.length) {
      return { node: this.root, offset: this.root.childNodes.length };
    }
    if (isText(atom.node)) {
      return { node: atom.node, offset: offset - atom.start };
    }

    const parent = atom.node.parentNode!;
    return { node: parent, offset: Array.prototype.indexOf.call(parent.childNodes, atom.node) };
  }

  /** The offset of a place, or undefined in furigana and outside the section. */
  offsetOf({ node, offset }: DomPoint): number | undefined {
    const element = node instanceof Element ? node : node.parentElement;

    if (!this.root.contains(node) || element?.closest(SKIPPED)) {
      return undefined;
    }

    const place = document.createRange();
    place.setStart(node, offset);

    const atomStart = document.createRange();
    const compare = (index: number) => {
      const atom = this.atoms[index].node;
      if (isText(atom)) {
        atomStart.setStart(atom, 0);
      } else {
        atomStart.setStartBefore(atom);
      }
      return atomStart.compareBoundaryPoints(Range.START_TO_START, place);
    };
    // A place before a text node, in its parent, comes before the start of its text.
    const index = lastIndexWhere(this.atoms.length, (i) => compare(i) <= 0);

    if (index === -1) {
      return 0;
    }

    const atom = this.atoms[index];
    if (atom.node === node) {
      return atom.start + offset;
    }

    return compare(index) === 0 ? atom.start : atom.start + atom.length;
  }

  /** Bookmark units before `offset`. */
  countBefore(offset: number) {
    const counts = this.countsBefore();

    if (offset >= this.length) {
      return counts[this.atoms.length];
    }

    const index = this.atomIndexAt(offset);
    const { node, start } = this.atoms[index];

    if (!isText(node) || offset === start || counts[index + 1] === counts[index]) {
      return counts[index];
    }

    return (
      counts[index] + getCharacterCount(document.createTextNode(node.data.slice(0, offset - start)))
    );
  }

  /** The offset of the character of index `count` in bookmark units, or the end of the section. */
  offsetOfCount(count: number) {
    const counts = this.countsBefore();
    const index = lastIndexWhere(
      this.atoms.length,
      (i) => i === 0 || counts[i] <= Math.max(count, 0)
    );

    if (index === -1 || count >= this.count) {
      return this.length;
    }

    // The atoms after it start after the character, and it holds some: it holds this one.
    const { node, start } = this.atoms[index];
    if (!isText(node)) {
      return start;
    }

    let left = count - counts[index];
    let at = start;

    for (const character of node.data) {
      if (getCharacterCount(document.createTextNode(character))) {
        if (left <= 0) {
          break;
        }
        left -= 1;
      }
      at += character.length;
    }

    return at;
  }

  /** Index of the atom holding the character at `offset`. */
  atomIndexAt(offset: number) {
    return lastIndexWhere(this.atoms.length, (i) => this.atoms[i].start <= offset);
  }

  private countsBefore() {
    if (!this.counts) {
      let total = 0;

      this.counts = this.atoms.map(({ node }) => {
        const before = total;
        const isHidden = !!node.parentElement?.closest('[aria-hidden], [hidden]');

        if (!isHidden && (isText(node) || node instanceof HTMLImageElement)) {
          total += getCharacterCount(node);
        }
        return before;
      });
      this.counts.push(total);
    }

    return this.counts;
  }
}
