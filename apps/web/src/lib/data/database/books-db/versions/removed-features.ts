/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

/**
 * What the stores of removed features held. The stores stay, unused, so that the database keeps its
 * version.
 */
export type StorageKey = string;
export type FsHandle = unknown;
export type RemoteContext = unknown;

export interface ReadingGoal {
  timeGoal: number;
  characterGoal: number;
  goalFrequency: string;
  goalStartDate: string;
  lastGoalModified: number;
}
