/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { getHostView } from '$lib/host/host-view';

/** The ranges of each highlight, in the whole sections. */
const highlighted = new Map<string, Range[]>();

function display(name: string, ranges: Range[]) {
  const displayed = getHostView()?.toDisplayed(ranges) ?? [];

  // A WebView older than 105 has no `CSS.highlights` and shows nothing.
  CSS.highlights?.set(name, new Highlight(...displayed));
}

/** Highlights ranges of the whole sections, in place of those highlighted under that name. */
export function setHighlight(name: string, ranges: Range[]) {
  highlighted.set(name, ranges);
  display(name, ranges);
}

export function clearHighlight(name: string) {
  highlighted.delete(name);
  CSS.highlights?.delete(name);
}

export function hasHighlight(name: string) {
  return highlighted.has(name);
}

/** Highlights again what is displayed, once it is other elements. */
export function refreshHighlights() {
  highlighted.forEach((ranges, name) => display(name, ranges));
}
