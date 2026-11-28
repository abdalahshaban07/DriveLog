import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { I18n } from '../../../../i18n/i18n';
import type { InstallMode } from '../../../../pwa/install-pwa';
import { PrimaryButton } from '../../../../ui/primary-button';

@Component({
  selector: 'app-install-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PrimaryButton],
  template: `
    <section class="card install-card" [attr.aria-label]="i18n.t('home.install.title')">
      <div class="install-card__head">
        <span class="install-card__icon" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <rect x="7" y="2.5" width="10" height="19" rx="2.4" />
            <path d="M12 8v6m0 0-2.4-2.4M12 14l2.4-2.4" />
            <path d="M10.5 18.5h3" />
          </svg>
        </span>
        <div>
          <h2 class="install-card__title">{{ i18n.t('home.install.title') }}</h2>
          <p class="install-card__body">
            {{ i18n.t(mode() === 'prompt' ? 'home.install.body' : 'home.install.iosBody') }}
          </p>
        </div>
      </div>

      @if (mode() === 'ios') {
        <ol class="install-card__steps">
          <li>{{ i18n.t('home.install.ios.1') }}</li>
          <li>{{ i18n.t('home.install.ios.2') }}</li>
          <li>{{ i18n.t('home.install.ios.3') }}</li>
        </ol>
      } @else if (mode() === 'ios-other-browser') {
        <p class="install-card__note">{{ i18n.t('home.install.iosOther') }}</p>
      }

      <div class="install-card__actions">
        @if (mode() === 'prompt') {
          <app-primary-button
            [label]="i18n.t('home.install.action')"
            (pressed)="install.emit()"
          />
          <button type="button" class="ghost-btn" (click)="dismiss.emit()">
            {{ i18n.t('home.install.later') }}
          </button>
        } @else {
          <button type="button" class="ghost-btn" (click)="dismiss.emit()">
            {{ i18n.t('home.install.gotIt') }}
          </button>
        }
      </div>
    </section>
  `,
  styles: `
    :host { display: block; margin-block-end: var(--space-4); }
    .install-card {
      border-inline-start: 3px solid var(--fuel);
      display: grid;
      gap: var(--space-3);
    }
    .install-card__head {
      display: flex;
      align-items: flex-start;
      gap: var(--space-3);
    }
    .install-card__icon {
      flex: none;
      display: grid;
      place-items: center;
      width: 2.5rem;
      height: 2.5rem;
      border-radius: var(--radius);
      background: color-mix(in srgb, var(--fuel) 16%, transparent);
      color: var(--fuel-ink, var(--fuel));
    }
    .install-card__icon svg {
      width: 1.4rem;
      height: 1.4rem;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.6;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .install-card__title { margin: 0 0 var(--space-1); font-size: 1rem; }
    .install-card__body { margin: 0; color: var(--muted); font-size: 0.9rem; }
    .install-card__steps {
      margin: 0;
      padding-inline-start: 1.25rem;
      display: grid;
      gap: var(--space-1);
      font-size: 0.9rem;
    }
    .install-card__note { margin: 0; font-size: 0.9rem; font-weight: 600; }
    .install-card__actions { display: grid; gap: var(--space-2); }
  `,
})
export class InstallCard {
  readonly i18n = inject(I18n);
  readonly mode = input.required<InstallMode | null>();
  readonly install = output<void>();
  readonly dismiss = output<void>();
}
