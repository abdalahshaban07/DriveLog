import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

@Component({
  selector: 'app-primary-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './primary-button.html',
  styleUrl: './primary-button.scss',
  host: {
    '[class.stretch]': 'stretch()',
  },
})
export class PrimaryButton {
  readonly label = input.required<string>();
  readonly disabled = input(false);
  readonly stretch = input(false);
  readonly tone = input<'fuel' | 'mint' | 'quiet'>('fuel');
  readonly type = input<'button' | 'submit'>('button');
  readonly pressed = output<void>();
}
