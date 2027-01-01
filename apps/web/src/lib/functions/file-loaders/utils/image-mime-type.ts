/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

export function imageMimeType(name: string) {
  const extension = name.split('.').pop()?.toLowerCase() || '';

  switch (extension) {
    case 'svg':
      return 'image/svg+xml';
    case 'png':
    case 'gif':
    case 'bmp':
    case 'webp':
      return `image/${extension}`;
    default:
      return 'image/jpeg';
  }
}
