/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import type { LoadData } from '../types';
import extractHtmlz from './extract-htmlz';
import { getFormattedElementHtmlz } from './generate-htmlz-html';
import htmlzTitle from './htmlz-title';
import getHtmlzCoverImageFilename from './get-htmlz-cover-image-filename';
import reduceObjToBlobs from '../utils/reduce-obj-to-blobs';

export default async function loadHtmlz(
  file: File,
  document: Document,
  lastBookModified: number
): Promise<LoadData> {
  const data = await extractHtmlz(file);
  const element = getFormattedElementHtmlz(data, document);

  const displayData = {
    title: htmlzTitle(data['metadata.opf'], file.name),
    hasThumb: true,
    styleSheet: data['style.css']
  };
  const blobData = reduceObjToBlobs(data);
  const coverImageFilename = getHtmlzCoverImageFilename();
  let coverImage: Blob | undefined;

  if (coverImageFilename) {
    coverImage = blobData[coverImageFilename];
    delete blobData[coverImageFilename];
  }

  return {
    ...displayData,
    elementHtml: element.innerHTML,
    blobs: blobData,
    coverImage,
    characters: 0,
    lastBookModified,
    lastBookOpen: 0
  };
}
