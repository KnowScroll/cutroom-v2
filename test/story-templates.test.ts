import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { sectionsOf } from '../src/templates.ts';

// Slice 8f (#163): the five story templates have no graphs or routes, and say so where the shots step reads it.
const root = path.join(import.meta.dirname, '..');
const STORIES = [
  'comic-story',
  'countryball-map-story',
  'low-poly',
  'toon3d-story-2d',
  'toon3d-story',
];

await test('every story template tells the shots step it has no h.graph and no h.route', async () => {
  for (const name of STORIES) {
    const text = await readFile(path.join(root, 'templates', `${name}.md`), 'utf8');
    const shots = sectionsOf(text).get('shots') ?? '';
    assert.match(shots, /No graph[^\n]*h\.graph[^\n]*h\.route|no h\.graph, h\.route/, name);
  }
});
