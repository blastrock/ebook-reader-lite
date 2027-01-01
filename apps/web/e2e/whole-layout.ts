/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { expect, type Page } from '@playwright/test';

export interface PageLayout {
  vertical: boolean;
  columns?: number;
  /** Declarations for the paragraphs. */
  paragraphs?: string;
}

export const LAYOUTS: Record<string, PageLayout> = {
  'vertical text': { vertical: true },
  'vertical text, justified, avoiding breaks': {
    vertical: true,
    paragraphs: 'text-align: justify; break-inside: avoid;'
  },
  'horizontal text': { vertical: false },
  'horizontal text, justified, avoiding breaks': {
    vertical: false,
    paragraphs: 'text-align: justify; break-inside: avoid;'
  },
  'horizontal text in two columns': { vertical: false, columns: 2 },
  'horizontal text in two columns, justified, avoiding breaks': {
    vertical: false,
    columns: 2,
    paragraphs: 'text-align: justify; break-inside: avoid;'
  }
};

export const WIDTH = 749;
export const HEIGHT = 934;
export const GAP = 40;

/** A blank page that can lay pages out as the reader does, in `#pages`. */
export async function preparePages(page: Page, { vertical, columns = 1, paragraphs }: PageLayout) {
  const pages = vertical
    ? `writing-mode: vertical-rl; column-width: ${HEIGHT}px; width: 100%; height: auto;`
    : `columns: ${columns} auto; height: ${HEIGHT}px;`;

  await page.setContent(`<style>
    body { margin: 0; }
    #screen { width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden; font: 30px/1.65 serif; }
    #pages { column-gap: ${GAP}px; column-fill: auto; ${pages} }
    #pages p { margin: 0; ${paragraphs ?? ''} }
  </style><div id="screen"><div id="pages"></div></div>`);
}

/** Distance between the starts of two pages. */
export function strideOf({ vertical }: PageLayout) {
  return (vertical ? HEIGHT : WIDTH) + GAP;
}

/** What begins a page: how much comes before it, and where it is on the page. */
export interface PageStart {
  /** Characters, images and line breaks before it, without furigana. */
  offset: number;
  x: number;
  y: number;
}

/**
 * Where each page of `selector`'s content starts, looking at every character of it: slow, and owes
 * nothing to the reader's own code.
 */
export async function measurePages(
  page: Page,
  selector: string,
  { vertical, stride }: { vertical: boolean; stride: number }
) {
  const starts = await page.evaluate(
    ([selector, vertical, stride]) => {
      const content = document.querySelector(selector)!;
      const origin = content.getBoundingClientRect();
      const starts: { offset: number; x: number; y: number }[] = [];
      const range = document.createRange();
      let offset = 0;

      const see = (rect: DOMRect | undefined) => {
        if (!rect) return;
        const along = vertical ? rect.top - origin.top : rect.left - origin.left;
        const index = Math.floor((along + 1) / stride);
        if (starts[index]) return;
        starts[index] = {
          offset,
          x: Math.round(vertical ? origin.right - rect.right : along - index * stride),
          y: Math.round(vertical ? along - index * stride : rect.top - origin.top)
        };
      };
      const visit = (node: Node) => {
        for (const child of node.childNodes) {
          if (child instanceof Text) {
            for (let i = 0; i < child.length; i += 1) {
              range.setStart(child, i);
              range.setEnd(child, i + 1);
              if (!' \t\n\r'.includes(child.data[i])) see(range.getClientRects()[0]);
              offset += 1;
            }
          } else if (child instanceof Element && !/^r[tp]$/i.test(child.nodeName)) {
            if (/^(img|svg|br|hr)$/i.test(child.nodeName)) {
              see(child.getClientRects()[0]);
              offset += 1;
            } else {
              visit(child);
            }
          }
        }
      };
      visit(content);
      return starts;
    },
    [selector, vertical, stride] as const
  );

  expect(starts.length, 'pages laid out').toBeGreaterThan(0);
  return starts as PageStart[];
}
