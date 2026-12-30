/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { HIGHLIGHT_NAME } from '$lib/host/host-lookup';
import { SEARCH_HIGHLIGHT_NAME } from '$lib/host/host-search';

// `::highlight()` needs a rule of its own: in a selector list, a WebView that does not know it would
// drop the whole rule. It only colours the text: WebView 109 paints a highlight's background away
// from vertical text, and the 50% grey stands out on every theme, e-ink included.
const hostStyles = `
.ttu-host rt,
.ttu-host rp {
  -webkit-touch-callout: none;
  -webkit-user-select: none;
  user-select: none;
}

.ttu-host ::selection {
  color: white;
  background: rgba(255, 0, 0, 0.6);
}

.ttu-host ::highlight(${HIGHLIGHT_NAME}) {
  color: rgb(128, 128, 128);
}

.ttu-host ::highlight(${SEARCH_HIGHLIGHT_NAME}) {
  color: rgb(128, 128, 128);
}
`;

export function installHostStyles() {
  document.documentElement.classList.add('ttu-host');

  const style = document.createElement('style');
  style.id = 'ttu-host-styles';
  style.textContent = hostStyles;
  document.head.append(style);
}
