import assert from 'node:assert/strict';
import { instantToWall, wallToInstant } from '../web-client/src/fields/publication-time.js';

assert.equal(wallToInstant('2030-01-01T08:00', 'Asia/Jakarta'), '2030-01-01T01:00:00.000Z');
assert.equal(instantToWall('2030-01-01T01:00:00Z', 'Asia/Jakarta'), '2030-01-01T08:00');
assert.equal(wallToInstant('', 'Asia/Jakarta'), undefined);
assert.throws(() => wallToInstant('2030-02-31T08:00', 'Asia/Jakarta'));
assert.throws(() => wallToInstant('2026-03-08T02:30', 'America/New_York'));
assert.throws(() => wallToInstant('2030-01-01T08:00', 'Invalid/Zone'));
console.log('PASS jadwal: konversi IANA/UTC, kosong, tanggal invalid dan gap DST.');
