#!/usr/bin/env node
import assert from 'node:assert/strict';
import { refundDeadline } from '../app-v2/src/lib/refund-deadline.ts';
const order = { status: 'claimed', claimed_at: '2026-09-15T10:23:00+08:00', at: '2026-09-01T00:00:00Z' };
assert.equal(refundDeadline(order), '2026-09-22T02:23:00.000Z', 'use activation, not purchase time');
assert.equal(refundDeadline({ ...order, claimed_at: null }), '2026-09-08T00:00:00.000Z', 'legacy rows use the same fallback as the server');
assert.equal(refundDeadline({ ...order, status: 'paid' }), null, 'do not start a window before activation');
assert.equal(refundDeadline({ ...order, claimed_at: 'invalid' }), null, 'do not fabricate a deadline');
assert.equal(refundDeadline({ ...order, claimed_at: '2026-10-30T12:00:00-04:00' }), '2026-11-06T16:00:00.000Z', '168 hours across daylight-saving changes');
console.log('Refund deadline: activation, legacy fallback, unactivated orders, invalid dates, and time-zone transitions passed.');
