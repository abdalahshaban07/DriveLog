import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import type { MsgKey } from '../i18n/en';
import { I18n } from '../i18n/i18n';
import { NavFacts } from './nav-facts';

type AddItem = {
  path: string;
  params?: Record<string, string>;
  labelKey: MsgKey;
  icon: readonly string[];
  lead?: boolean;
  /** A line under the name, from what is already saved. */
  fact?: 'lastFill' | 'nextService' | 'nextPaper';
};

/** Everything a driver logs, one tap from the bottom bar on any page. */
export const ADD_ITEMS: readonly AddItem[] = [
  {
    path: '/fill-up',
    labelKey: 'add.fill',
    icon: ['M5 20.5V7.4A1.4 1.4 0 0 1 6.4 6h5.2A1.4 1.4 0 0 1 13 7.4v13.1z', 'M7.5 9.5h3', 'M13 10h2.4l2.6 2.6V17a1.4 1.4 0 0 0 2.8 0v-5.2L18 9'],
    lead: true,
    fact: 'lastFill',
  },
  {
    path: '/maintenance',
    params: { add: '1' },
    labelKey: 'add.service',
    fact: 'nextService',
    icon: [
      'M14.8 4.6a3.4 3.4 0 0 0-4.4 4.4L5.2 14.2a2.2 2.2 0 1 0 3.1 3.1l5.2-5.2a3.4 3.4 0 0 0 4.4-4.4l-2.3 2.3-2.2-2.2z',
    ],
  },
  {
    path: '/other-expenses',
    labelKey: 'add.expense',
    icon: ['M7 3.5h10V20l-2.5-1.4L12 20l-2.5-1.4L7 20z', 'M9.5 8h5', 'M9.5 12h5'],
  },
  {
    path: '/breakdowns',
    params: { add: '1' },
    labelKey: 'add.breakdown',
    icon: ['M12 3.8 21 19.2H3z', 'M12 9.4v4.4', 'M12 16.6v.4'],
  },
  {
    path: '/vault',
    params: { add: '1' },
    labelKey: 'add.document',
    fact: 'nextPaper',
    icon: ['M4 6h16v12H4z', 'M8 10h4.5', 'M8 13.5h8'],
  },
];

@Component({
  selector: 'app-add-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './add-sheet.html',
  styleUrl: './add-sheet.scss',
})
export class AddSheet {
  readonly i18n = inject(I18n);
  private readonly router = inject(Router);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  readonly items = ADD_ITEMS;
  readonly facts = inject(NavFacts);

  /** A native modal dialog: it traps focus, closes on Escape or Back, and returns focus to the button. */
  open(): void {
    const el = this.dialog().nativeElement;
    if (!el.open) el.showModal();
  }

  close(): void {
    this.dialog().nativeElement.close();
  }

  onBackdrop(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.close();
  }

  async go(item: AddItem): Promise<void> {
    this.close();
    // On the same page the router keeps the component, so an open correction would stay
    // open and "add" would overwrite that record. Leave and come back for a blank form.
    if (this.router.url.split(/[?#]/)[0] === item.path) {
      await this.router.navigateByUrl('/more', { skipLocationChange: true });
    }
    await this.router.navigate([item.path], { queryParams: item.params ?? {} });
  }
}
