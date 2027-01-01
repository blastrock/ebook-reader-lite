/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { CONTINUED_CLASS } from '$lib/components/book-reader/book-reader-paged/page-window';

/** What undoes a style of the start of a block, for each way to have one. */
const UNDO: Record<string, string> = {
  before: 'content: none !important;',
  'first-line': `
    font: inherit !important;
    letter-spacing: inherit !important;
    text-transform: inherit !important;
    word-spacing: inherit !important;`,
  'first-letter': `
    float: none !important;
    font: inherit !important;
    letter-spacing: inherit !important;
    margin: 0 !important;
    padding: 0 !important;
    text-transform: inherit !important;`
};

/**
 * Rules for the blocks whose start is on an earlier page than those displayed. Only for the styles
 * the book has: a rule for first letters alone makes the browser set them apart.
 */
export function continuedRules(styleSheet: string, parentSelector: string) {
  return Object.entries(UNDO)
    .filter(([pseudo]) => styleSheet.includes(`:${pseudo}`))
    .map(([pseudo, rules]) => `${parentSelector} .${CONTINUED_CLASS}::${pseudo} {${rules}}`)
    .join('\n');
}
