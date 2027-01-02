/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { expect, test } from '@playwright/test';
import { LONG_BOOK, LONG_TITLE } from './fixture-book';
import { ensureBook, installRecordingHost, openBook, setViewMode, VIEW_MODES } from './helpers';

for (const viewMode of VIEW_MODES) {
  test(`the reader bar offers only what the app uses (${viewMode})`, async ({ page }) => {
    await installRecordingHost(page);
    await setViewMode(page, viewMode);
    // A book with images.
    await openBook(page, await ensureBook(page, LONG_BOOK, LONG_TITLE));
    await page.locator('button.fixed.inset-x-0.top-0').click();

    await expect(page.getByTitle('Create Bookmark')).toBeVisible();
    await expect(page.getByTitle('Open Table of Contents')).toBeVisible();
    await expect(page.getByTitle('Complete Book')).toHaveCount(0);
    await expect(page.getByTitle('Open Custom Point Actions')).toHaveCount(0);
    await expect(page.getByTitle('Toggle Fullscreen')).toHaveCount(0);
    await expect(page.getByTitle('Go to Reader Settings')).toBeVisible();
    await expect(page.getByTitle('Open Image Gallery')).toHaveCount(0);
  });
}
