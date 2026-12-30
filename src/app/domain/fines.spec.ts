import { describe, expect, it } from 'vitest';
import { finesReminder } from './fines';

describe('the reminder to look the fines up', () => {
  const window = { fireOn: '2027-03-01', expireOn: '2027-03-30' };

  it('comes a month before the renewal', () => {
    expect(finesReminder('2027-03-31', undefined)).toEqual(window);
    expect(finesReminder('2027-03-31', '2026-08-01')).toEqual(window);
  });

  it('stays quiet when they were looked up lately', () => {
    expect(finesReminder('2027-03-31', '2027-02-20')).toBeNull();
    expect(finesReminder('2027-03-31', '2027-03-10')).toBeNull();
  });
});
