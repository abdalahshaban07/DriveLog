import { describe, expect, it } from 'vitest';
import {
  addDaysIso,
  buildPushReminders,
  mergePushDues,
  pruneSent,
  PUSH_MAX_PER_RUN,
  selectToSend,
  todayInTimeZone,
} from './push-schedule';

const titles = { soon: 'soon', overdue: 'overdue' };
const rem = buildPushReminders([{ id: 'license', dueDate: '2026-12-10', label: 'License' }], titles);

describe('push schedule', () => {
  it('adds days across month and year ends', () => {
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysIso('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDaysIso('2028-03-01', -1)).toBe('2028-02-29');
  });

  it('sends nothing before the due-soon window', () => {
    expect(selectToSend(rem, new Set(), '2026-11-25')).toEqual([]);
  });

  it('sends "soon" on day 14 before, once', () => {
    const first = selectToSend(rem, new Set(), '2026-11-26');
    expect(first.map((r) => r.id)).toEqual(['license.soon.2026-12-10']);
    expect(selectToSend(rem, new Set([first[0]!.id]), '2026-11-27')).toEqual([]);
  });

  it('a late job still sends "soon" inside the window (nothing missed)', () => {
    expect(selectToSend(rem, new Set(), '2026-12-09').map((r) => r.id)).toEqual([
      'license.soon.2026-12-10',
    ]);
  });

  it('sends "overdue" on the due day and still up to 7 days late, then drops it', () => {
    const sent = new Set(['license.soon.2026-12-10']);
    expect(selectToSend(rem, sent, '2026-12-10').map((r) => r.id)).toEqual([
      'license.overdue.2026-12-10',
    ]);
    expect(selectToSend(rem, sent, '2026-12-17')).toHaveLength(1);
    expect(selectToSend(rem, sent, '2026-12-18')).toEqual([]);
  });

  it('never sends the soon reminder once the item is overdue', () => {
    expect(selectToSend(rem, new Set(), '2026-12-10').map((r) => r.id)).toEqual([
      'license.overdue.2026-12-10',
    ]);
  });

  it('a new due date is a new reminder even for the same item', () => {
    const renewed = buildPushReminders(
      [{ id: 'license', dueDate: '2027-12-10', label: 'License' }],
      titles,
    );
    expect(renewed[0]!.id).not.toBe(rem[0]!.id);
  });

  it('caps one run and sends the rest on the next', () => {
    const many = buildPushReminders(
      ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, dueDate: '2026-12-01', label: id })),
      titles,
    );
    const run1 = selectToSend(many, new Set(), '2026-12-01');
    expect(run1).toHaveLength(PUSH_MAX_PER_RUN);
    const run2 = selectToSend(many, new Set(run1.map((r) => r.id)), '2026-12-01');
    expect(run2.length).toBeGreaterThan(0);
    expect(new Set([...run1, ...run2].map((r) => r.id)).size).toBe(run1.length + run2.length);
  });

  it('ignores bad dates', () => {
    expect(buildPushReminders([{ id: 'x', dueDate: 'soon', label: 'x' }], titles)).toEqual([]);
  });

  it('reads the calendar day in the phone timezone', () => {
    const now = new Date('2026-12-09T22:30:00Z');
    expect(todayInTimeZone('Africa/Cairo', now)).toBe('2026-12-10');
    expect(todayInTimeZone('UTC', now)).toBe('2026-12-09');
    expect(todayInTimeZone('Not/AZone', now)).toBe('2026-12-09');
  });

  it('prunes sent marks of reminders that no longer exist', () => {
    expect(pruneSent(['license.soon.2026-12-10', 'gone.soon.2025-01-01'], rem)).toEqual([
      'license.soon.2026-12-10',
    ]);
  });
});

import { formatPush } from './push-schedule';

describe('vault document dues', () => {
  const base = [
    { id: 'license', dueDate: '2026-12-04', label: 'الرخصة' },
    { id: 'maint-m1', dueDate: '2026-12-02', label: 'تيل الفرامل' },
  ];
  it('adds insurance and inspection documents with their kind', () => {
    const merged = mergePushDues(base, [
      { id: 'doc-a1', dueDate: '2026-12-01', label: 'التأمين', kind: 'insurance' },
      { id: 'doc-b2', dueDate: '2026-12-20', label: 'الفحص', kind: 'inspection' },
    ]);
    expect(merged.map((d) => d.id)).toEqual(['license', 'maint-m1', 'doc-a1', 'doc-b2']);
    const reminders = buildPushReminders(merged, titles);
    const ins = reminders.find((r) => r.id.startsWith('doc-a1.soon.'));
    expect(ins?.kind).toBe('insurance');
  });
  it('a vault license or registration replaces the Car date (no duplicates)', () => {
    const merged = mergePushDues(base, [
      { id: 'doc-c3', dueDate: '2027-01-10', label: 'الرخصة', kind: 'license' },
    ]);
    expect(merged.map((d) => d.id)).toEqual(['maint-m1', 'doc-c3']);
  });
  it('formats insurance and inspection pushes in Arabic and English', () => {
    const [soonIns] = buildPushReminders(
      [{ id: 'doc-a1', dueDate: '2026-12-10', label: 'التأمين', kind: 'insurance' }],
      titles,
    );
    expect(formatPush(soonIns!, '2026-12-01', 'ar').title).toBe('DriveLog · التأمين قرّبت');
    expect(formatPush(soonIns!, '2026-12-01', 'ar').body).toContain('فاضل');
    expect(formatPush(soonIns!, '2026-12-01', 'en').title).toBe('DriveLog · Insurance due soon');
    const [soonInsp] = buildPushReminders(
      [{ id: 'doc-b2', dueDate: '2026-12-10', label: 'الفحص', kind: 'inspection' }],
      titles,
    );
    expect(formatPush(soonInsp!, '2026-12-01', 'ar').title).toBe('DriveLog · الفحص قرّبت');
    expect(formatPush(soonInsp!, '2026-12-01', 'en').title).toBe('DriveLog · Inspection due soon');
  });
});

describe('formatPush', () => {
  const soon = { id: 'maint-abc.soon.2026-12-05', fireOn: '2026-11-21', expireOn: '2026-12-04', title: 't', body: 'فرامل' };
  it('says item type, days left and the due date in Arabic', () => {
    const r = formatPush(soon, '2026-11-27', 'ar');
    expect(r.title).toBe('DriveLog · صيانة قرّبت');
    expect(r.body).toContain('فرامل');
    expect(r.body).toContain('فاضل 8 أيام');
  });
  it('handles overdue and today', () => {
    const od = { ...soon, id: 'maint-abc.overdue.2026-11-25' };
    expect(formatPush(od, '2026-11-27', 'ar').body).toContain('فات يومين');
    expect(formatPush(od, '2026-11-25', 'ar').body).toContain('النهاردة');
    expect(formatPush(od, '2026-11-27', 'ar').title).toContain('عدّت ميعادها');
  });
  it('works in English and keeps old reminders readable', () => {
    expect(formatPush(soon, '2026-12-04', 'en').body).toContain('1 day left');
    expect(formatPush({ ...soon, id: 'weird' }, '2026-11-27', 'ar').title).toBe('t');
  });
});

import { buildMonthlyReminder, isMonthlyReminder, planDevice } from './push-schedule';

describe('monthly summary push', () => {
  it('fires on the 1st of the next month and expires after 3 days', () => {
    const r = buildMonthlyReminder('2026-11', 'DriveLog · Your car this month', 'Nov: 100 spent');
    expect(r).toMatchObject({ id: 'month.2026-11', fireOn: '2026-12-01', expireOn: '2026-12-04' });
    expect(buildMonthlyReminder('2026-12', 't', 'b')?.fireOn).toBe('2027-01-01');
    expect(buildMonthlyReminder('bad', 't', 'b')).toBeNull();
  });

  it('is sent with its stored text, once, on the right day', () => {
    const r = buildMonthlyReminder('2026-11', 'T', 'B')!;
    expect(isMonthlyReminder(r)).toBe(true);
    expect(formatPush(r, '2026-12-01', 'en')).toEqual({ title: 'T', body: 'B' });
    const device = { tz: 'Africa/Cairo', lang: 'en', reminders: [r], sent: [] as string[] };
    expect(planDevice(device, new Date('2026-11-30T12:00:00Z')).toSend).toHaveLength(0);
    expect(planDevice(device, new Date('2026-12-01T06:15:00Z')).toSend).toHaveLength(1);
    expect(planDevice({ ...device, sent: [r.id] }, new Date('2026-12-01T06:15:00Z')).toSend).toHaveLength(0);
    expect(planDevice(device, new Date('2026-12-06T06:15:00Z')).toSend).toHaveLength(0);
  });
});
