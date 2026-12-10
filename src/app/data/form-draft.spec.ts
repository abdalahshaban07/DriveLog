import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bindFormDraft, clearFormDrafts, FormDrafts } from './form-draft';

describe('form drafts', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
  });
  it('captures changed fields only in a separate draft, restores, and discards', () => {
    const store = TestBed.inject(FormDrafts);
    const value = signal('');
    let draft = TestBed.runInInjectionContext(() =>
      bindFormDraft(store, 'maintenance:car:new', { value }),
    );
    TestBed.tick();
    expect(store.read('maintenance:car:new')).toBeNull();
    value.set('oil');
    TestBed.tick();
    expect(store.read('maintenance:car:new')).toEqual({ value: 'oil' });
    draft.stop();
    const next = signal('');
    draft = TestBed.runInInjectionContext(() =>
      bindFormDraft(store, 'maintenance:car:new', { value: next }),
    );
    expect(next()).toBe('oil');
    expect(draft.restored()).toBe(true);
    draft.clear();
    TestBed.tick();
    expect(store.read('maintenance:car:new')).toBeNull();
  });

  it('persists only explicit user changes, ignores programmatic defaults, and still restores', async () => {
    const store = TestBed.inject(FormDrafts);
    const grade = signal<string | null>(null);
    const liters = signal('');
    const fields = { grade, liters };
    let draft = TestBed.runInInjectionContext(() =>
      bindFormDraft(store, 'fill:car:new', fields, { userChangesOnly: true }),
    );
    TestBed.tick();

    // Async defaults/data do not create a draft.
    grade.set('gasoline92');
    draft.acceptProgrammaticChange('grade');
    TestBed.tick();
    expect(store.read('fill:car:new')).toBeNull();

    // An explicit user edit writes the full current form snapshot.
    liters.set('20');
    draft.markChanged('liters');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.read('fill:car:new')).toEqual({ grade: 'gasoline92', liters: '20' });
    draft.stop();

    // The initial baseline survives reload, including the late grade default.
    const restoredGrade = signal<string | null>(null);
    const restoredLiters = signal('');
    let draftAgain = TestBed.runInInjectionContext(() =>
      bindFormDraft(
        store,
        'fill:car:new',
        { grade: restoredGrade, liters: restoredLiters },
        { userChangesOnly: true },
      ),
    );
    expect(draftAgain.restored()).toBe(true);
    expect(restoredGrade()).toBe('gasoline92');
    expect(restoredLiters()).toBe('20');
    restoredLiters.set('');
    draftAgain.markChanged('liters');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.read('fill:car:new')).toBeNull();
    draftAgain.stop();

  });

  it('scopes by car and record and clears only app drafts on restore/wipe', () => {
    const store = TestBed.inject(FormDrafts);
    store.write('car-a:new', { value: 'a' });
    store.write('car-b:edit', { value: 'b' });
    expect(store.read('car-b:new')).toBeNull();
    localStorage.setItem('other-app', 'keep');
    clearFormDrafts();
    expect(store.read('car-a:new')).toBeNull();
    expect(localStorage.getItem('other-app')).toBe('keep');
  });
  it('shows storage failure instead of claiming the draft was saved', () => {
    const store = TestBed.inject(FormDrafts);
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw Error('quota');
    });
    store.write('a', { value: 'x' });
    expect(store.failed()).toBe(true);
    write.mockRestore();
  });
});
