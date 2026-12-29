import test from 'node:test';
import assert from 'node:assert/strict';
import { DiceView } from '../src/dice3d.js';

// Nur die Wurfberechnung, ohne Bildschirm
const view = Object.assign(Object.create(DiceView.prototype), { bounds: { xHalf: 4.1, zNear: 5.3, zFar: -4.2 } });

test('Würfe kommen zügig zur Ruhe und liegen am Ende flach auf dem Tisch', () => {
  for (const n of [1, 3, 6]) {
    let total = 0;
    for (let i = 0; i < 25; i++) {
      const sim = view.simulate(n);
      total += sim.frames / 60;
      assert.ok(sim.flat);
      assert.ok(sim.events.every((e) => e.frame < sim.frames), 'jeder Aufprall ist zu hören');
      for (let d = 0; d < n; d++) {
        const o = ((sim.frames - 1) * n + d) * 7;
        assert.ok(Math.abs(sim.data[o + 1] - 0.5) < 0.06, 'Würfel liegt auf dem Tisch');
      }
    }
    assert.ok(total / 25 < 1.9, `im Schnitt ${(total / 25).toFixed(2)} s mit ${n} Würfeln`); // früher 2,1 s mit sechs
  }
});
