import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Db } from '../../data/db';
import { countryFromCurrency } from '../../domain/country';
import { todayDateOnly } from '../../domain/dues';
import type { OtherExpense } from '../../domain/models';
import { I18n } from '../../i18n/i18n';
import { ConfirmBar } from '../../ui/confirm-bar';
import { DateField } from '../../ui/date-field';
import { NumericField } from '../../ui/numeric-field';
import { PageHeader } from '../../ui/page-header';
import { PageLine } from '../../ui/page-line/page-line';
import { PrimaryButton } from '../../ui/primary-button';
import { TextField } from '../../ui/text-field';

/** The Egyptian Public Prosecution. Its inner addresses change, so the link stops at the door. */
const OFFICIAL_SITE = 'https://ppo.gov.eg/';

@Component({
  selector: 'app-fines',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    PageHeader,
    PageLine,
    RouterLink,
    TextField,
    NumericField,
    DateField,
    PrimaryButton,
    ConfirmBar,
  ],
  templateUrl: './fines.html',
  styleUrls: ['../other-expenses/other-expenses.scss', './fines.scss'],
})
export class FinesPage {
  readonly i18n = inject(I18n);
  readonly db = inject(Db);
  readonly router = inject(Router);

  readonly site = OFFICIAL_SITE;
  readonly inEgypt = computed(() => countryFromCurrency(this.db.settings().currency) === 'EG');

  readonly editing = signal<OtherExpense | null>(null);
  readonly formOpen = signal(false);
  readonly pendingDelete = signal<string | null>(null);
  readonly saving = signal(false);
  readonly label = signal('');
  readonly amount = signal('');
  readonly date = signal(todayDateOnly());
  readonly amountError = signal('');

  private readonly newestFirst = computed(() =>
    [...this.db.fines()].sort(
      (a, b) =>
        (b.fineDate ?? b.date).localeCompare(a.fineDate ?? a.date) ||
        b.createdAt.localeCompare(a.createdAt),
    ),
  );
  readonly unpaid = computed(() => this.newestFirst().filter((row) => row.fine === 'unpaid'));
  readonly paid = computed(() => this.newestFirst().filter((row) => row.fine === 'paid'));
  readonly owed = computed(() => this.unpaid().reduce((sum, row) => sum + row.amount, 0));

  async checkedToday(): Promise<void> {
    await this.db.updateCar({ finesCheckedAt: todayDateOnly() });
  }

  openForm(): void {
    this.formOpen.set(true);
    document.scrollingElement?.scrollTo(0, 0);
  }

  closeForm(): void {
    this.formOpen.set(false);
    this.editing.set(null);
    this.label.set('');
    this.amount.set('');
    this.date.set(todayDateOnly());
    this.amountError.set('');
  }

  startEdit(row: OtherExpense): void {
    this.editing.set(row);
    this.label.set(row.label);
    this.amount.set(String(row.amount));
    this.date.set(row.fineDate ?? row.date);
    this.amountError.set('');
    this.openForm();
  }

  async save(): Promise<void> {
    const amount = Number(this.amount());
    if (!this.amount().trim() || !Number.isFinite(amount) || amount <= 0) {
      this.amountError.set(this.i18n.t('fines.err.amount'));
      return;
    }
    this.amountError.set('');
    const row = this.editing();
    this.saving.set(true);
    try {
      await this.db.saveOtherExpense({
        id: row?.id,
        label: this.label().trim() || this.i18n.t('fines.defaultLabel'),
        amount,
        // The day it was paid stays when only the fine itself is corrected.
        date: row?.fine === 'paid' ? row.date : this.date(),
        note: row?.note,
        fine: row?.fine ?? 'unpaid',
        fineDate: this.date(),
      });
      this.closeForm();
    } finally {
      this.saving.set(false);
    }
  }

  async pay(row: OtherExpense): Promise<void> {
    if (this.editing()?.id === row.id) {
      this.closeForm();
    }
    await this.db.saveOtherExpense({
      ...row,
      fine: 'paid',
      fineDate: row.fineDate ?? row.date,
      date: todayDateOnly(),
    });
  }

  async confirmDelete(): Promise<void> {
    const id = this.pendingDelete();
    this.pendingDelete.set(null);
    if (!id) {
      return;
    }
    if (this.editing()?.id === id) {
      this.closeForm();
    }
    await this.db.deleteOtherExpense(id);
  }

  formatMoney(value: number): string {
    return this.i18n.formatMoney(value, this.db.settings().currency, 0);
  }
}
