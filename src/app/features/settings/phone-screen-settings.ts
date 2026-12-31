import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Phone } from '../../core/phone';
import { I18n } from '../../i18n/i18n';

/** Phone app only: what the app puts on the phone's home screen. */
@Component({
  selector: 'app-phone-screen-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './phone-screen-settings.html',
  styleUrl: './settings.scss',
})
export class PhoneScreenSettings {
  readonly i18n = inject(I18n);

  readonly noWidget = signal(false);
  readonly seasonIcon = signal(true);

  constructor() {
    void Phone.seasonIcon().then(({ on }) => this.seasonIcon.set(on));
  }

  async setSeasonIcon(event: Event): Promise<void> {
    const { checked } = event.target as HTMLInputElement;
    this.seasonIcon.set((await Phone.seasonIcon({ on: checked })).on);
  }

  async addWidget(): Promise<void> {
    this.noWidget.set(!(await Phone.addWidget()).asked);
  }
}
