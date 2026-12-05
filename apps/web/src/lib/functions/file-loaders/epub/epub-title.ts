/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { isOPFType, type EpubContent, type EpubOPFContent } from './types';

/** The book's title: the first usable `dc:title` of its OPF, else `fallback`. */
export default function epubTitle(contents: EpubContent | EpubOPFContent, fallback: string) {
  const metadata = isOPFType(contents)
    ? contents['opf:package']['opf:metadata']
    : contents.package.metadata;

  if (metadata) {
    const titleValues = Array.isArray(metadata['dc:title'])
      ? metadata['dc:title']
      : [metadata['dc:title']];

    for (const dcTitle of titleValues) {
      if (typeof dcTitle === 'string') {
        return dcTitle;
      } else if (dcTitle && dcTitle['#text']) {
        return dcTitle['#text'];
      }
    }
  }

  return fallback;
}
