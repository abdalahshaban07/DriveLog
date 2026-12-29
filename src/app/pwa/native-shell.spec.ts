import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeTopLayer, isRoot } from './native-shell';

describe('Back on the phone', () => {
  afterEach(() => (document.body.innerHTML = ''));

  function dialog(): HTMLDialogElement {
    const el = document.createElement('dialog');
    el.setAttribute('open', '');
    el.close = () => el.removeAttribute('open');
    document.body.append(el);
    return el;
  }

  it('does nothing when no layer is open, so the page itself goes back', () => {
    expect(closeTopLayer(document)).toBe(false);
  });

  it('closes the dialog on top and leaves the one under it', () => {
    const under = dialog();
    const top = dialog();
    expect(closeTopLayer(document)).toBe(true);
    expect(top.hasAttribute('open')).toBe(false);
    expect(under.hasAttribute('open')).toBe(true);
  });

  it('lets a dialog close itself its own way', () => {
    const el = dialog();
    const onCancel = vi.fn((e: Event) => e.preventDefault());
    el.addEventListener('cancel', onCancel);
    expect(closeTopLayer(document)).toBe(true);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(el.hasAttribute('open')).toBe(true);
  });

  it('closes an open menu before the dialog that holds it', () => {
    const el = dialog();
    el.innerHTML = '<app-select-field class="open"></app-select-field>';
    const onKey = vi.fn((e: Event) => (e as KeyboardEvent).key);
    el.firstElementChild!.addEventListener('keydown', onKey);
    expect(closeTopLayer(document)).toBe(true);
    expect(onKey).toHaveReturnedWith('Escape');
    expect(el.hasAttribute('open')).toBe(true);
  });

  it('answers a question with cancel', () => {
    document.body.innerHTML = '<div role="dialog" aria-modal="true"></div>';
    const onKey = vi.fn();
    document.addEventListener('keydown', onKey, { once: true });
    expect(closeTopLayer(document)).toBe(true);
    expect(onKey).toHaveBeenCalledTimes(1);
  });
});

describe('isRoot', () => {
  it('lets Back leave the app only where nothing is behind the page', () => {
    expect(isRoot('/', true, false)).toBe(true);
    expect(isRoot('/welcome', false, false)).toBe(true);
    // Opened from About.
    expect(isRoot('/welcome', true, false)).toBe(false);
    // Opened from the welcome page, or first because the records are damaged.
    expect(isRoot('/setup', false, false)).toBe(false);
    expect(isRoot('/setup', false, true)).toBe(true);
  });
});
