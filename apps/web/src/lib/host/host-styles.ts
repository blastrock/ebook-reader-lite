/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { HIGHLIGHT_NAME } from '$lib/host/host-lookup';

// `::highlight()` needs a rule of its own: in a selector list, a WebView that does not know it would
// drop the whole rule.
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
  color: white;
  background-color: rgba(255, 0, 0, 0.6);
}
`;

export function installHostStyles() {
  document.documentElement.classList.add('ttu-host');

  const style = document.createElement('style');
  style.id = 'ttu-host-styles';
  style.textContent = hostStyles;
  document.head.append(style);
}
