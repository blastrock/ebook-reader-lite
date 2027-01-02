/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import {
  faCog,
  faDoorOpen,
  faHashtag,
  faTriangleExclamation
} from '@fortawesome/free-solid-svg-icons';

export const mergeEntries = {
  SETTINGS: {
    routeId: '/settings',
    label: 'Settings',
    icon: faCog,
    title: 'Go to Reader Settings'
  },
  EXIT: { routeId: '', label: 'Exit', icon: faDoorOpen, title: 'Exit the reader' },
  JUMP_TO_POSITION: {
    routeId: '',
    label: 'Jump',
    icon: faHashtag,
    title: 'Jump to Position'
  },
  DOMAIN_HINT: {
    routeId: '',
    label: 'Domain Hint',
    icon: faTriangleExclamation,
    title: 'Old Domain used'
  }
};
