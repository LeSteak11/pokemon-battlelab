import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {toId} from '../src/lib/ids.js';

describe('toId', () => {
  it('matches Showdown-style identifiers', () => {
    assert.equal(toId('Ogerpon-Wellspring'), 'ogerponwellspring');
    assert.equal(toId("Farfetch’d"), 'farfetchd');
    assert.equal(toId('Kommo-o'), 'kommoo');
  });
});
