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
  /** Whether it is hidden from the reader: it then holds no bookmark units. */
  isHidden: boolean;
}

/** Furigana, and the label the reader adds to a blurred image. */
const SKIPPED = 'rt, rp, .spoiler-label';

/** Characters counted before the count so far is remembered. */
const COUNT_STEP = 2000;

function isText(node: Node): node is Text {
  return node.nodeType === Node.TEXT_NODE;
}

/** Collects the atoms of `node`, from the offset `start`, and gives the offset they end at. */
function collectAtoms(node: Node, atoms: Atom[], start: number, isHidden: boolean) {
  let end = start;

  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (isText(child)) {
      atoms.push({ node: child, start: end, length: child.length, isHidden });
      end += child.length;
    } else if (child instanceof Element) {
      switch (child.localName) {
        case 'rt':
        case 'rp':
          break;
        case 'img':
        case 'svg':
        case 'br':
        case 'hr':
          atoms.push({ node: child, start: end, length: 1, isHidden });
          end += 1;
          break;
        default:
          if (!child.classList.contains('spoiler-label')) {
            end = collectAtoms(
              child,
              atoms,
              end,
              isHidden || child.hasAttribute('aria-hidden') || child.hasAttribute('hidden')
            );
          }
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

  /** Offsets before which the bookmark units are known, in order, and how many there are. */
  private knownOffsets = [0];

  private knownCounts = [0];

  constructor(readonly root: ParentNode & Node) {
    const atoms: Atom[] = [];

    this.length = collectAtoms(root, atoms, 0, false);
    this.atoms = atoms;
  }

  /** Bookmark units in the section. */
  get count() {
    return this.countBefore(this.length);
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

  /** Takes the bookmark units before some offsets as known. The first offset is 0. */
  setKnownCounts(offsets: Iterable<number>, counts: Iterable<number>) {
    this.knownOffsets = Array.from(offsets);
    this.knownCounts = Array.from(counts);
  }

  /** Bookmark units before `offset`. */
  countBefore(offset: number) {
    const end = Math.min(offset, this.length);
    const known = lastIndexWhere(this.knownOffsets.length, (i) => this.knownOffsets[i] <= end);
    const start = this.knownOffsets[known];
    let count = this.knownCounts[known];

    for (
      let index = Math.max(this.atomIndexAt(start), 0);
      index < this.atoms.length && this.atoms[index].start < end;
      index += 1
    ) {
      const atom = this.atoms[index];
      count += countAtom(atom, start - atom.start, end - atom.start);
    }

    if (end - start >= COUNT_STEP) {
      this.knownOffsets.splice(known + 1, 0, end);
      this.knownCounts.splice(known + 1, 0, count);
    }

    return count;
  }

  /** The offset of the character of index `count` in bookmark units, or the end of the section. */
  offsetOfCount(count: number) {
    const target = Math.max(count, 0);
    const known = lastIndexWhere(this.knownCounts.length, (i) => this.knownCounts[i] <= target);
    const from = this.knownOffsets[known];
    let counted = this.knownCounts[known];

    for (let index = Math.max(this.atomIndexAt(from), 0); index < this.atoms.length; index += 1) {
      const atom = this.atoms[index];
      const start = Math.max(from - atom.start, 0);
      const inAtom = countAtom(atom, start, atom.length);

      if (counted + inAtom > target) {
        return atom.start + start + offsetInAtom(atom, start, target - counted);
      }
      counted += inAtom;
    }

    return this.length;
  }

  /** Index of the atom holding the character at `offset`. */
  atomIndexAt(offset: number) {
    return lastIndexWhere(this.atoms.length, (i) => this.atoms[i].start <= offset);
  }
}

/** Bookmark units of an atom between two offsets in it. */
function countAtom({ node, length, isHidden }: Atom, start: number, end: number) {
  if (isHidden) {
    return 0;
  }
  if (isText(node)) {
    const isWhole = start <= 0 && end >= length;
    return getCharacterCount(
      isWhole ? node : document.createTextNode(node.data.slice(Math.max(start, 0), end))
    );
  }

  return node instanceof HTMLImageElement ? getCharacterCount(node) : 0;
}

/** Where the character of index `count` is, after `start`, in an atom that holds it. */
function offsetInAtom({ node }: Atom, start: number, count: number) {
  if (!isText(node)) {
    return 0;
  }

  let left = count;
  let offset = 0;

  for (const character of node.data.slice(start)) {
    if (getCharacterCount(document.createTextNode(character))) {
      if (left <= 0) {
        break;
      }
      left -= 1;
    }
    offset += character.length;
  }

  return offset;
}
