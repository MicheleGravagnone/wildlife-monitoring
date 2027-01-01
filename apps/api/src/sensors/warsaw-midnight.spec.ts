import { warsawMidnight } from './warsaw-midnight.js';

describe('warsawMidnight', () => {
  it.each([
    ['winter', '2027-01-02T12:00:00Z', '2027-01-01T23:00:00.000Z'],
    ['summer', '2027-07-02T12:00:00Z', '2027-07-01T22:00:00.000Z'],
    // Already the next day in Warsaw, though not yet in UTC
    ['late UTC evening', '2027-01-02T23:30:00Z', '2027-01-02T23:00:00.000Z'],
    [
      'day clocks go forward',
      '2027-03-28T12:00:00Z',
      '2027-03-27T23:00:00.000Z',
    ],
    ['day clocks go back', '2027-10-31T12:00:00Z', '2027-10-30T22:00:00.000Z'],
  ])('finds the start of the day in %s', (_name, now, expected) => {
    expect(warsawMidnight(new Date(now)).toISOString()).toBe(expected);
  });
});
