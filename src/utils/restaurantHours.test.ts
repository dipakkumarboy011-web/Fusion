import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIstTimestampMs,
  getRestaurantOperatingStatus,
  parseSimulatedIstClockOffsetMs,
} from './restaurantHours.ts';

test('IST operating schedule: 09:59:59 AM IST is CLOSED with morning opening banner', () => {
  const ts = buildIstTimestampMs(2026, 11, 27, 9, 59, 59);
  const status = getRestaurantOperatingStatus(ts);

  assert.equal(status.isOpen, false);
  assert.equal(status.period, 'before_open');
  assert.equal(status.currentTimeFormatted, '09:59 AM');
  assert.equal(
    status.bannerHeadline,
    'Online ordering starts at 10:00 AM. We will be happy to serve you soon!'
  );
  assert.equal(
    status.bannerSubtext,
    'Online ordering is currently unavailable because it is 09:59 AM IST. Ordering starts at 10:00 AM.'
  );
});

test('IST operating schedule: exactly 10:00:00 AM IST is OPEN automatically', () => {
  const ts = buildIstTimestampMs(2026, 11, 27, 10, 0, 0);
  const status = getRestaurantOperatingStatus(ts);

  assert.equal(status.isOpen, true);
  assert.equal(status.period, 'open');
  assert.equal(status.currentTimeFormatted, '10:00 AM');
});

test('IST operating schedule: 12:00 PM, 05:00 PM, and 09:59:59 PM IST are OPEN', () => {
  for (const [h, m, s, expectedTime] of [
    [12, 0, 0, '12:00 PM'],
    [17, 0, 0, '05:00 PM'],
    [21, 59, 59, '09:59 PM'],
  ] as const) {
    const ts = buildIstTimestampMs(2026, 11, 27, h, m, s);
    const status = getRestaurantOperatingStatus(ts);
    assert.equal(status.isOpen, true, `Expected OPEN at ${expectedTime}`);
    assert.equal(status.period, 'open');
    assert.equal(status.currentTimeFormatted, expectedTime);
  }
});

test('IST operating schedule: exactly 10:00:00 PM IST and 10:15 PM IST are CLOSED with after-close banner', () => {
  const atClose = getRestaurantOperatingStatus(
    buildIstTimestampMs(2026, 11, 27, 22, 0, 0)
  );
  assert.equal(atClose.isOpen, false);
  assert.equal(atClose.period, 'after_close');
  assert.equal(atClose.currentTimeFormatted, '10:00 PM');
  assert.equal(
    atClose.bannerHeadline,
    'Sorry, we are currently closed. Online ordering will reopen tomorrow at 10:00 AM.'
  );
  assert.equal(
    atClose.bannerSubtext,
    'Online ordering is currently unavailable because it is 10:00 PM IST. We will reopen tomorrow at 10:00 AM.'
  );

  const lateNight = getRestaurantOperatingStatus(
    buildIstTimestampMs(2026, 11, 27, 22, 15, 0)
  );
  assert.equal(lateNight.isOpen, false);
  assert.equal(lateNight.period, 'after_close');
  assert.equal(lateNight.currentTimeFormatted, '10:15 PM');
  assert.equal(
    lateNight.bannerSubtext,
    'Online ordering is currently unavailable because it is 10:15 PM IST. We will reopen tomorrow at 10:00 AM.'
  );
});

test('IST operating schedule: midnight rollover transitions from after_close to before_open and reopens next day at 10:00 AM IST', () => {
  const beforeMidnight = getRestaurantOperatingStatus(
    buildIstTimestampMs(2026, 11, 27, 23, 59, 59)
  );
  assert.equal(beforeMidnight.isOpen, false);
  assert.equal(beforeMidnight.period, 'after_close');

  const midnight = getRestaurantOperatingStatus(
    buildIstTimestampMs(2026, 11, 28, 0, 0, 0)
  );
  assert.equal(midnight.isOpen, false);
  assert.equal(midnight.period, 'before_open');
  assert.equal(midnight.currentTimeFormatted, '12:00 AM');

  const nextMorningOpen = getRestaurantOperatingStatus(
    buildIstTimestampMs(2026, 11, 28, 10, 0, 0)
  );
  assert.equal(nextMorningOpen.isOpen, true);
  assert.equal(nextMorningOpen.period, 'open');
  assert.equal(nextMorningOpen.currentDateFormatted, '28 Nov 2026');
});

test('parseSimulatedIstClockOffsetMs handles valid HH:MM[:SS] and ignores invalid values', () => {
  const ref = buildIstTimestampMs(2026, 11, 27, 14, 0, 0);
  const offset = parseSimulatedIstClockOffsetMs('09:59:58', ref);
  assert.notEqual(offset, null);
  const statusBefore = getRestaurantOperatingStatus(ref + offset!);
  assert.equal(statusBefore.isOpen, false);
  assert.equal(statusBefore.period, 'before_open');
  const statusAfter = getRestaurantOperatingStatus(ref + offset! + 3000);
  assert.equal(statusAfter.isOpen, true);
  assert.equal(statusAfter.period, 'open');

  assert.equal(parseSimulatedIstClockOffsetMs('invalid', ref), null);
  assert.equal(parseSimulatedIstClockOffsetMs('25:99', ref), null);
});
