/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { build, type Rollup } from 'vite';

const source = join(import.meta.dirname, '..', 'src');

/** A source module as a script that sets `window[name]` to its exports. */
async function bundleModule(path: string, name: string) {
  const result = (await build({
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: { $lib: join(source, 'lib') } },
    build: {
      write: false,
      minify: false,
      lib: { entry: join(source, 'lib', path), name, formats: ['iife'], fileName: name },
      rollupOptions: { output: { exports: 'named' } }
    }
  })) as Rollup.RollupOutput[];

  return `${result[0].output[0].code}\nwindow.${name} = ${name};`;
}

const bundles = new Map<string, Promise<string>>();

/** Makes the module at `path`, from `$lib`, available to `page` as `window[name]`. */
export async function exposeModule(page: Page, path: string, name: string) {
  const bundle = bundles.get(path) ?? bundleModule(path, name);
  bundles.set(path, bundle);
  await page.addScriptTag({ content: await bundle });
}
