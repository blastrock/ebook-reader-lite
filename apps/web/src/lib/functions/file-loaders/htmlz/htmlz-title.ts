/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { XMLParser } from 'fast-xml-parser';

/** The book's title: the `dc:title` of its `metadata.opf`, else `fallback`. */
export default function htmlzTitle(metadataOpf: string, fallback: string): string {
  const parser = new XMLParser();
  const metadata = parser.parse(metadataOpf)?.package?.metadata;

  if (metadata && metadata['dc:title']) {
    return metadata['dc:title'];
  }

  return fallback;
}
