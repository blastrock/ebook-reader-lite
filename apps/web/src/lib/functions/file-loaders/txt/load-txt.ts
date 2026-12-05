/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import type { LoadData } from '$lib/functions/file-loaders/types';
import extractTxt from '$lib/functions/file-loaders/txt/extract-txt';
import { getFormattedElementTxt } from '$lib/functions/file-loaders/txt/generate-txt-html';

/** A TXT book's title: its file name without `.txt`. */
export function txtTitle(name: string) {
  return name.replace(/\.txt$/, '');
}

export default async function loadTxt(file: File, lastBookModified: number): Promise<LoadData> {
  const data = await extractTxt(file);
  const { element, characters } = getFormattedElementTxt(data);

  return {
    title: txtTitle(file.name),
    styleSheet: '',
    elementHtml: element.innerHTML,
    blobs: {},
    coverImage: undefined,
    hasThumb: false,
    characters,
    lastBookModified,
    lastBookOpen: 0
  };
}
