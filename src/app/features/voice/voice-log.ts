import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { I18n } from '../../i18n/i18n';
import type { MsgKey } from '../../i18n/en';
import { Db } from '../../data/db';
import type { FuelGrade } from '../../domain/models';
import { PrimaryButton } from '../../ui/primary-button';
import { VoiceLogState } from './voice-log-state';

const GRADE_KEYS: Record<FuelGrade, MsgKey> = {
  gasoline92: 'home.fuel92',
  gasoline95: 'home.fuel95',
  diesel: 'home.fuelDiesel',
  solar: 'home.fuelSolar',
  cng: 'fillUp.grade.cng',
  custom: 'fillUp.lastPaid',
};

/** Mic toggle + live transcript + confirm/cancel review. State: VoiceLogState. */
@Component({
  selector: 'app-voice-log',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PrimaryButton],
  templateUrl: './voice-log.html',
  styleUrl: './voice-log.scss',
  host: { '[class.voice-expanded]': 'expanded()' },
})
export class VoiceLog {
  readonly i18n = inject(I18n);
  readonly voice = inject(VoiceLogState);
  private readonly db = inject(Db);
  readonly currency = computed(() => this.db.settings().currency);
  /** Off where the button sits beside a title and the example would not fit. */
  readonly hint = input(true);
  /** Listening, reviewing or explaining an error needs the full row. */
  readonly expanded = computed(
    () => this.voice.listening() || this.voice.stage() === 'review' || !!this.voice.error(),
  );

  gradeLabel(g: FuelGrade): string {
    return this.i18n.t(GRADE_KEYS[g]);
  }

  toggle(): void {
    if (this.voice.listening()) {
      this.voice.stop();
    } else {
      this.voice.start();
    }
  }
}