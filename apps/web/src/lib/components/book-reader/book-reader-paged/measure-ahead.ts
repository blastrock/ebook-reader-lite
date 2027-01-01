/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { logger } from '$lib/data/logger';

/** How long the reader is left alone before the work starts, in ms. */
const DELAY = 1000;

/** How long the browser may put a piece off, in ms: it is given its idle time, if there is any. */
const IDLE_TIMEOUT = 500;

function idle() {
  return new Promise<void>((resolve) => {
    requestIdleCallback(() => resolve(), { timeout: IDLE_TIMEOUT });
  });
}

/**
 * Measures the pages around the reader before they are needed, a piece at a time: the section being
 * read, the next one, then the one before.
 */
export class MeasureAhead {
  private section: number | undefined;

  private timer: ReturnType<typeof setTimeout> | undefined;

  private isRunning = false;

  private isPaused = false;

  private isDestroyed = false;

  constructor(
    private readonly sectionCount: number,
    /** Measures the next piece of a section, and says whether it was the last one. */
    private readonly extend: (section: number) => Promise<boolean>
  ) {}

  /** The section being read. */
  setSection(section: number) {
    this.section = section;
    this.schedule();
  }

  /** No new piece until `resume`. */
  pause() {
    this.isPaused = true;
  }

  resume() {
    this.isPaused = false;
    this.schedule();
  }

  destroy() {
    this.isDestroyed = true;
    clearTimeout(this.timer);
  }

  private schedule() {
    if (this.isRunning || this.isDestroyed || this.section === undefined) {
      return;
    }

    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.run(), DELAY);
  }

  private async run() {
    this.isRunning = true;

    try {
      await this.measure();
    } catch (error: any) {
      logger.warn(`Cannot measure the pages ahead: ${error.message}`);
    } finally {
      this.isRunning = false;
    }
  }

  private async measure() {
    let done = new Set<number>();
    let { section } = this;

    while (!this.isPaused && !this.isDestroyed) {
      if (section !== this.section) {
        ({ section } = this);
        done = new Set();
      }

      const next = [section!, section! + 1, section! - 1].find(
        (candidate) => candidate >= 0 && candidate < this.sectionCount && !done.has(candidate)
      );
      if (next === undefined) {
        break;
      }

      await idle();
      if (!this.isPaused && !this.isDestroyed && (await this.extend(next))) {
        done.add(next);
      }
    }
  }
}
