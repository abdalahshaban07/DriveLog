import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Db } from '../../data/db';
import { planTrip, type TripDue } from '../../domain/trip';
import { I18n } from '../../i18n/i18n';
import { ReminderSource } from '../../pwa/reminder-source';
import { NumericField } from '../../ui/numeric-field';

/** The km of a trip against what is due by km, and what its fuel may cost. */
@Component({
  selector: 'app-trip-check',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NumericField],
  template: `
    <section class="card stack trip" [attr.aria-label]="i18n.t('trip.title')">
      <h2 class="section-title">{{ i18n.t('trip.title') }}</h2>
      <app-numeric-field [label]="i18n.t('trip.km')" [(value)]="km" />
      @if (plan(); as trip) {
        <div class="trip__answer" role="status">
          @if (trip.dues.length) {
            <ul class="trip__dues">
              @for (due of trip.dues; track $index) {
                <li [attr.data-late]="due.leftKm <= 0">
                  <strong>{{ due.label }}</strong>
                  <span>{{ dueText(due) }}</span>
                </li>
              }
            </ul>
          } @else {
            <p>{{ i18n.t(trip.watched ? 'trip.clear' : 'trip.unwatched') }}</p>
          }
          @if (fuelText(); as fuel) {
            <p class="trip__fuel">{{ fuel }}</p>
          } @else {
            <p class="trip__how">{{ i18n.t('trip.noFuel') }}</p>
          }
          <p class="trip__how">
            {{ howText() }} {{ i18n.t('trip.from', { km: db.car()!.currentOdometer }) }}
          </p>
        </div>
      }
    </section>
  `,
  styles: `
    .trip__answer {
      display: grid;
      gap: var(--space-3);
    }
    .trip__answer p {
      margin: 0;
    }
    .trip__dues {
      display: grid;
      gap: var(--space-2);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .trip__dues li {
      display: grid;
      gap: 0.1rem;
      padding-inline-start: var(--space-3);
      border-inline-start: 3px solid var(--warn);
    }
    .trip__dues li[data-late='true'] {
      border-color: var(--stop);
    }
    .trip__fuel {
      font-weight: 700;
    }
    .trip__how {
      color: var(--muted);
      font-size: 0.85rem;
      line-height: 1.6;
    }
  `,
})
export class TripCheck {
  readonly i18n = inject(I18n);
  readonly db = inject(Db);
  private readonly reminders = inject(ReminderSource);

  readonly km = signal('');

  readonly plan = computed(() => {
    const km = Number(this.km());
    const car = this.db.car();
    return car && km > 0
      ? planTrip(km, car.currentOdometer, this.reminders.localDues(), this.db.fillUps())
      : null;
  });

  readonly fuelText = computed(() => {
    const fuel = this.plan()?.fuel;
    return fuel
      ? this.i18n.t('trip.fuel', {
          amount: this.i18n.formatUnit(
            Math.round(fuel.amount),
            fuel.gas ? 'common.m3' : 'common.liters',
          ),
          cost: this.money(fuel.cost, 0),
        })
      : null;
  });

  readonly howText = computed(() => {
    const fuel = this.plan()?.fuel;
    return fuel
      ? this.i18n.t('trip.how', {
          per100: this.i18n.formatUnit(
            fuel.per100,
            fuel.gas ? 'common.m3Per100' : 'common.lPer100',
            1,
          ),
          price: this.money(fuel.unitPrice, 2),
        })
      : '';
  });

  dueText({ leftKm }: TripDue): string {
    if (leftKm > 0) {
      return this.i18n.t('trip.left', { left: leftKm });
    }
    return leftKm < 0 ? this.i18n.t('trip.over', { over: -leftKm }) : this.i18n.t('trip.now');
  }

  private money(value: number, digits: number): string {
    return this.i18n.formatMoney(value, this.db.settings().currency, digits);
  }
}
