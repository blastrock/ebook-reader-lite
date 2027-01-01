/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { expect, test } from '@playwright/test';
import {
  ensureFixtureBook,
  installRecordingHost,
  openBook,
  setViewMode,
  VIEW_MODES
} from './helpers';

for (const viewMode of VIEW_MODES) {
  test(`the reader bar offers only what the app uses (${viewMode})`, async ({ page }) => {
    await installRecordingHost(page);
    await setViewMode(page, viewMode);
    await openBook(page, await ensureFixtureBook(page));
    await page.locator('button.fixed.inset-x-0.top-0').click();

    await expect(page.getByTitle('Create Bookmark')).toBeVisible();
    await expect(page.getByTitle('Open Table of Contents')).toBeVisible();
    await expect(page.getByTitle('Complete Book')).toHaveCount(0);
    await expect(page.getByTitle('Open Custom Point Actions')).toHaveCount(0);
  });
}
