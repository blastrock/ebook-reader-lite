/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { FuriganaStyle } from '$lib/data/furigana-style';
import type { TextMarginMode } from '$lib/data/text-margin-mode';

/**
 * Every setting that can move a page break. The page cache takes its key from all of them: what
 * cannot move a break, like the colours, stays out.
 */
export interface ReaderStyle {
  verticalMode: boolean;
  fontFeatureSettings: string;
  verticalTextOrientation: string;
  prioritizeReaderStyles: boolean;
  enableTextJustification: boolean;
  enableTextWrapPretty: boolean;
  fontFamilyGroupOne: string;
  fontFamilyGroupTwo: string;
  fontWeight: number | null;
  fontSize: number;
  lineHeight: number;
  textIndentation: number;
  textMarginMode: TextMarginMode;
  textMarginValue: number;
  hideFurigana: boolean;
  furiganaStyle: FuriganaStyle;
  hideSpoilerImage: boolean;
  /** Maximum size of the page across its first dimension, 0 for none. */
  secondDimensionMaxValue: number;
  /** Margin on the two sides the text is read along. */
  firstDimensionMargin: number;
  avoidPageBreak: boolean;
  /** Columns of a page of horizontal text, 0 to choose from its width. */
  pageColumns: number;
}

export interface ReaderColours {
  fontColor: string;
  backgroundColor: string;
  hintFuriganaFontColor: string;
  hintFuriganaShadowColor: string;
}

/** The classes of the `.book-content` element that both view modes share. */
export function contentClasses(style: ReaderStyle) {
  const furigana = {
    [FuriganaStyle.Hide]: 'hide',
    [FuriganaStyle.Partial]: 'partial',
    [FuriganaStyle.Toggle]: 'toggle',
    [FuriganaStyle.Full]: 'full'
  }[style.furiganaStyle];

  return [
    'book-content m-auto',
    `book-content--writing-${style.verticalMode ? 'vertical' : 'horizontal'}-rl`,
    furigana && `book-content--furigana-style-${furigana}`,
    style.hideFurigana && 'book-content--hide-furigana',
    style.hideSpoilerImage && 'book-content--hide-spoiler-image',
    style.fontWeight && 'ttu-apply-font-weight',
    style.prioritizeReaderStyles && 'ttu-apply-important',
    style.enableTextJustification && 'ttu-apply-justification',
    style.textMarginMode === 'manual' && 'ttu-margin-manual',
    style.enableTextWrapPretty && 'ttu-text-wrap-pretty'
  ]
    .filter(Boolean)
    .join(' ');
}

/** The inline style of the `.book-content` element that both view modes share. */
export function contentStyle(style: ReaderStyle, colours: ReaderColours) {
  const margin = style.firstDimensionMargin ? `${style.firstDimensionMargin}px` : '';
  const [before, after] = style.verticalMode ? ['left', 'right'] : ['top', 'bottom'];

  return Object.entries({
    color: colours.fontColor,
    'font-size': `${style.fontSize}px`,
    'line-height': style.lineHeight,
    [`padding-${before}`]: margin,
    [`padding-${after}`]: margin,
    '--font-family-serif': style.fontFamilyGroupOne,
    '--font-family-sans-serif': style.fontFamilyGroupTwo,
    '--font-weight': style.fontWeight ?? '',
    '--book-content-hint-furigana-font-color': colours.hintFuriganaFontColor,
    '--book-content-hint-furigana-shadow-color': colours.hintFuriganaShadowColor,
    '--book-content-text-margin': `${style.textMarginValue ?? 0}rem`,
    '--book-content-text-intendation': `${style.textIndentation ?? 0}rem`,
    'font-feature-settings': style.fontFeatureSettings,
    'text-orientation': style.verticalTextOrientation
  })
    .filter(([, value]) => value !== '' && value !== undefined)
    .map(([name, value]) => `${name}: ${value};`)
    .join(' ');
}
