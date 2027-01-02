/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { expect, test, type Page } from '@playwright/test';
import {
  ensureFixtureBook,
  installRecordingHost,
  openBook,
  pageText,
  setViewMode
} from './helpers';

test.use({ hasTouch: true });

/** Slides a finger across the page, as the browser sees it: it may take the gesture for itself. */
async function swipe(page: Page, fromX: number, toX: number) {
  const session = await page.context().newCDPSession(page);
  const y = 500;
  const steps = 10;

  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: fromX, y }]
  });
  for (let i = 1; i <= steps; i += 1) {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: fromX + ((toX - fromX) * i) / steps, y }]
    });
    await page.waitForTimeout(10);
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(300);
  await session.detach();
}

async function expectSwipesToTurn(page: Page) {
  const first = await pageText(page);

  // Vertical text: the next page is on the left.
  await swipe(page, 200, 600);
  expect(await pageText(page)).not.toBe(first);

  await swipe(page, 600, 200);
  expect(await pageText(page)).toBe(first);
}

test.beforeEach(async ({ page }) => {
  await installRecordingHost(page);
  await setViewMode(page, 'paginated');
});

test('a swipe turns the page', async ({ page }) => {
  await openBook(page, await ensureFixtureBook(page));

  await expectSwipesToTurn(page);
});

test('a swipe still turns the page once the size has changed', async ({ page }) => {
  await openBook(page, await ensureFixtureBook(page));
  await page.setViewportSize({ width: 800, height: 960 });
  await page.waitForTimeout(600);

  await expectSwipesToTurn(page);
});
