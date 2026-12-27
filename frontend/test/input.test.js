import test from 'node:test';
import assert from 'node:assert/strict';
const on = {};
globalThis.addEventListener = (n, f) => { on[n] = f; }; globalThis.removeEventListener = () => {};
const { Input } = await import('../src/game/input.js');
const make = () => { const i = new Input(() => {}); i.active = true; return i; };
const ev = (code, repeat = false) => ({ code, repeat, target: { tagName: 'BODY' }, preventDefault() {} });

test('fingers: gas holds while the arrows change over', () => {
  const i = make(); i.press(1, 'up'); i.press(2, 'left'); assert.deepEqual([i.read().throttle, i.read().steer], [1, 1]);
  i.press(3, 'right'); assert.equal(i.read().steer, -1); i.release(2); assert.equal(i.read().steer, -1);
  i.release(3); assert.deepEqual([i.read().throttle, i.read().steer], [1, 0]);
  i.press(4, 'up'); i.release(1); assert.equal(i.read().throttle, 1); i.release(); assert.equal(i.read().throttle, 0);
});
test('keys: newest arrow steers, the older one takes over again', () => {
  const i = make(); on.keydown(ev('KeyW')); on.keydown(ev('KeyA')); on.keydown(ev('KeyD')); assert.deepEqual([i.read().throttle, i.read().steer], [1, -1]);
  on.keydown(ev('KeyA', true)); assert.equal(i.read().steer, -1); on.keyup(ev('KeyD')); assert.equal(i.read().steer, 1);
  on.keydown(ev('ArrowUp')); on.keyup(ev('KeyW')); assert.equal(i.read().throttle, 1); on.blur(); assert.deepEqual([i.read().throttle, i.read().steer], [0, 0]);
});
