import { test } from 'vitest';
import assert from 'node:assert/strict';
import { pickTouch, trackTap, emptyTap } from '../../js/interaction/touchPicking.ts';

const point = (x, y = 0, z = 0) => ({ x, y, z });
const vertex = { start: point(0) };
const edge = { start: point(-50), end: point(50) };

test('CSS radius and vertex priority', () => {
  for (const target of [vertex, edge]) {
    for (const y of [8, 22]) assert.equal(pickTouch(point(0, y), [target]).index, 0);
    assert.equal(pickTouch(point(0, 23), [target]), null);
  }
  assert.equal(pickTouch(point(12), [edge, vertex]).index, 1);
  assert.equal(pickTouch(point(25, 8), [edge]).ratio, 0.75);
  assert.equal(pickTouch(point(73), [edge]), null);
});

test('nearest, with frontmost winning subpixel ties', () => {
  const near = { start: point(0.5, 0, -1) };
  assert.equal(pickTouch(point(0), [vertex, near]).index, 1);
  assert.equal(pickTouch(point(0), [{ start: point(3, 0, -1) }, vertex]).index, 1);
  assert.equal(pickTouch(point(0), [edge, { start: point(0), end: point(0, 0, -1) }]).ratio, 1);
});

test('tap requires one uninterrupted pointer within 10px throughout', () => {
  let state = emptyTap;
  function send(type, id = 1, x = 0, eligible = true) {
    const result = trackTap(state, type, id, point(x), eligible);
    state = result.state;
    return result.tap;
  }
  send('down');
  assert.equal(send('up', 1, 10), true);
  assert.equal(send('up'), false);
  send('down');
  assert.equal(send('up', 1, 11), false);
  send('down');
  send('move', 1, 20);
  assert.equal(send('up'), false);
  send('down');
  assert.equal(send('cancel'), false);
  assert.equal(send('up'), false);
  send('down', 1, 0, false);
  assert.equal(send('up'), false);
  for (const first of [1, 2]) {
    send('down');
    send('down', 2, 0, false);
    assert.equal(send('up', first), false);
    assert.equal(send('up', 3 - first), false);
    send('down');
    assert.equal(send('up'), true);
  }
});
