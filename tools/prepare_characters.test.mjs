// The character asset tool (S9) must write GLBs the game can read back: a round trip through readGlb/writeGlb keeps the
// JSON and the bytes, and compact() keeps exactly the accessors asked for (renumbered, 4-byte aligned). The prepared
// files in public/ must hold every model and clip the data names.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { compact, readGlb, writeGlb } from './prepare_characters.mjs';

const repo = resolve(import.meta.dirname, '..');

test('readGlb reads back what writeGlb wrote', () => {
  const json = { asset: { version: '2.0' }, nodes: [{ name: 'a' }] }, bin = Buffer.from([1, 2, 3, 4, 5]);
  const back = readGlb(writeGlb(json, bin));
  assert.deepEqual(back.json, json);
  assert.deepEqual([...back.bin.subarray(0, 5)], [1, 2, 3, 4, 5]);
});

test('compact keeps only the listed accessors, renumbered and aligned', () => {
  const bin = Buffer.from([1, 2, 3, 9, 9, 9, 9, 4, 5, 6, 7, 8]);
  const json = {
    accessors: [{ bufferView: 0, count: 3 }, { bufferView: 1, count: 4 }, { bufferView: 2, count: 5 }],
    bufferViews: [{ byteOffset: 0, byteLength: 3 }, { byteOffset: 3, byteLength: 4 }, { byteOffset: 7, byteLength: 5 }],
  };
  const { map, bin: out } = compact(json, bin, [2, 0, 2]);
  assert.equal(json.accessors.length, 2);
  assert.equal(map.get(2), 0); assert.equal(map.get(0), 1); assert.equal(map.has(1), false);
  assert.deepEqual([...out.subarray(0, 5)], [4, 5, 6, 7, 8]);
  assert.equal(json.bufferViews[1].byteOffset % 4, 0);
  assert.deepEqual([...out.subarray(json.bufferViews[1].byteOffset, json.bufferViews[1].byteOffset + 3)], [1, 2, 3]);
});

test('the prepared files hold every model and clip the data names', () => {
  const dir = resolve(repo, 'public/models/characters');
  const character = JSON.parse(readFileSync(resolve(repo, 'data/character.json'), 'utf8'));
  const npcs = JSON.parse(readFileSync(resolve(repo, 'data/npcs.json'), 'utf8'));
  for (const look of [character.player, ...npcs.looks]) {
    const { json } = readGlb(readFileSync(resolve(dir, `${look.model}.glb`)));
    assert.equal(json.animations, undefined, `${look.model}: animations are stripped`);
    for (const bone of ['torso', 'head', 'arm-left', 'arm-right', 'leg-left', 'leg-right']) assert.ok(json.nodes.some((n) => n.name === bone), `${look.model}: ${bone}`);
  }
  const clips = readGlb(readFileSync(resolve(dir, 'animations.glb'))).json.animations.map((a) => a.name);
  for (const name of Object.values(character.animation.clips)) assert.ok(clips.includes(name), `clip ${name}`);
});
