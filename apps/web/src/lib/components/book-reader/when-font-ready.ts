/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import type { ReaderStyle } from '$lib/components/book-reader/reader-style';
import { isStoredFont, type UserFont } from '$lib/data/fonts';
import { logger } from '$lib/data/logger';

function isFontLoaded(font: string) {
  try {
    return document.fonts.check(font);
  } catch (error: any) {
    logger.error(`Error checking Font Load: ${error.message}`);
    return true;
  }
}

/**
 * Resolves once the main font can be measured with: to true if it is loaded, to false if the text
 * will be laid out with another one.
 */
export async function whenFontReady(style: ReaderStyle, userFonts: UserFont[]) {
  const name = style.fontFamilyGroupOne;
  const font = `${style.fontSize}px ${name || 'serif'}`;

  if (isFontLoaded(font)) {
    return true;
  }

  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(
      () => {
        logger.error(`Error loading primary Font: ${name}`);
        resolve(false);
      },
      isStoredFont(name, userFonts) ? 30000 : 10000
    );

    document.fonts.addEventListener(
      'loadingdone',
      () => {
        clearTimeout(timer);
        resolve(isFontLoaded(font));
      },
      { once: true }
    );
  });
}
