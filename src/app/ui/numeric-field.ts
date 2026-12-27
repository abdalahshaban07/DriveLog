import { ChangeDetectionStrategy, Component, computed, inject, input, model, output, signal } from '@angular/core';
import { I18n } from '../i18n/i18n';

/** Keep digits and a single decimal point. */
export function sanitizeDecimal(raw: string): string {
  const next = raw.replace(/[^\d.]/g, '');
  const dot = next.indexOf('.');
  if (dot === -1) {
    return next;
  }
  return next.slice(0, dot + 1) + next.slice(dot + 1).replace(/\./g, '');
}

@Component({
  selector: 'app-numeric-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './numeric-field.html',
})
export class NumericField {
  readonly label = input.required<string>();
  readonly value = model('');
  readonly error = input('');
  readonly touch = output<void>();
  readonly errorId = `err-${Math.random().toString(36).slice(2, 8)}`;
  private readonly i18n = inject(I18n);
  private readonly focused = signal(false);

  /** Eastern digits at rest, Latin digits while typing (keypads and parsing stay ASCII). */
  readonly display = computed(() => {
    const raw = this.value();
    if (this.focused() || this.i18n.language() !== 'ar') {
      return raw;
    }
    return raw.replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]!);
  });

  /**
   * Swaps the digits now rather than on the next render: a later swap would drop whatever
   * Tab or a double tap selected, and the new number would be typed after the old one.
   */
  onFocus(event: Event): void {
    this.focused.set(true);
    const el = event.target as HTMLInputElement;
    const shown = this.display();
    if (el.value === shown) {
      return;
    }
    const { selectionStart, selectionEnd } = el;
    el.value = shown;
    el.setSelectionRange(selectionStart, selectionEnd);
  }

  onBlur(event: FocusEvent): void {
    this.focused.set(false);
    const el = event.target as HTMLInputElement;
    el.value = this.display();
    this.touch.emit();
  }

  onBeforeInput(event: InputEvent): void {
    if (event.data && /[^\d.]/.test(event.data)) {
      event.preventDefault();
    }
  }

  onInput(event: Event): void {
    const el = event.target as HTMLInputElement;
    const cleaned = sanitizeDecimal(el.value);
    if (el.value !== cleaned) {
      el.value = cleaned;
    }
    this.value.set(cleaned);
  }
}
