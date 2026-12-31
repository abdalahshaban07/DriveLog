import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { setupGuard, setupPageGuard } from './core/guards/setup.guard';

const insightsChartsRedirect: CanActivateFn = () =>
  inject(Router).createUrlTree(['/'], { queryParams: { view: 'charts' } });

export const routes: Routes = [
  {
    path: 'welcome',
    loadComponent: () =>
      import('./features/welcome/welcome').then((m) => m.WelcomePage),
  },
  {
    path: 'setup',
    loadComponent: () =>
      import('./features/first-run/first-run').then((m) => m.FirstRunPage),
    canActivate: [setupPageGuard],
  },
  {
    path: '',
    loadComponent: () => import('./features/home/home').then((m) => m.HomePage),
    canActivate: [setupGuard],
  },
  {
    path: 'fuel',
    loadComponent: () => import('./features/fuel/fuel').then((m) => m.FuelPage),
    canActivate: [setupGuard],
  },
  {
    path: 'around',
    loadComponent: () =>
      import('./features/around/around').then((m) => m.AroundPage),
    canActivate: [setupGuard],
  },
  {
    path: 'fill-up',
    loadComponent: () =>
      import('./features/fill-up/fill-up').then((m) => m.FillUpPage),
    canActivate: [setupGuard],
  },
  {
    path: 'history/fill-ups',
    loadComponent: () =>
      import('./features/fill-up-history/fill-up-history').then(
        (m) => m.FillUpHistoryPage,
      ),
    canActivate: [setupGuard],
  },
  {
    path: 'history/maintenance',
    loadComponent: () =>
      import('./features/maintenance-history/maintenance-history').then(
        (m) => m.MaintenanceHistoryPage,
      ),
    canActivate: [setupGuard],
  },
  {
    path: 'maintenance',
    loadComponent: () =>
      import('./features/maintenance/maintenance').then((m) => m.MaintenancePage),
    canActivate: [setupGuard],
  },
  {
    path: 'health',
    loadComponent: () =>
      import('./features/health/health').then((m) => m.HealthPage),
    canActivate: [setupGuard],
  },
  {
    path: 'health/:partId',
    loadComponent: () =>
      import('./features/health/health-detail').then((m) => m.HealthDetailPage),
    canActivate: [setupGuard],
  },
  {
    path: 'budget',
    loadComponent: () =>
      import('./features/budget/budget').then((m) => m.BudgetPage),
    canActivate: [setupGuard],
  },
  {
    path: 'parts/custom',
    loadComponent: () =>
      import('./features/parts/custom-part').then((m) => m.CustomPartPage),
    canActivate: [setupGuard],
  },
  {
    path: 'insights',
    canActivate: [insightsChartsRedirect],
    loadComponent: () => import('./features/home/home').then((m) => m.HomePage),
  },
  {
    path: 'more',
    loadComponent: () => import('./features/more/more').then((m) => m.MorePage),
    canActivate: [setupGuard],
  },
  {
    path: 'breakdowns',
    loadComponent: () =>
      import('./features/breakdowns/breakdowns').then((m) => m.BreakdownsPage),
    canActivate: [setupGuard],
  },
  {
    path: 'other-expenses',
    loadComponent: () =>
      import('./features/other-expenses/other-expenses').then(
        (m) => m.OtherExpensesPage,
      ),
    canActivate: [setupGuard],
  },
  {
    path: 'fines',
    loadComponent: () => import('./features/fines/fines').then((m) => m.FinesPage),
    canActivate: [setupGuard],
  },
  {
    path: 'vault',
    loadComponent: () =>
      import('./features/document-vault/document-vault').then(
        (m) => m.DocumentVaultPage,
      ),
    canActivate: [setupGuard],
  },
  {
    path: 'upcoming',
    loadComponent: () =>
      import('./features/upcoming/upcoming').then((m) => m.UpcomingPage),
    canActivate: [setupGuard],
  },
  {
    path: 'pre-trip',
    loadComponent: () =>
      import('./features/pre-trip/pre-trip').then((m) => m.PreTripPage),
    canActivate: [setupGuard],
  },
  {
    path: 'passport',
    loadComponent: () =>
      import('./features/car-passport/car-passport').then((m) => m.CarPassportPage),
    canActivate: [setupGuard],
  },
  {
    path: 'assistant',
    loadComponent: () =>
      import('./features/assistant/assistant').then((m) => m.AssistantPage),
    canActivate: [setupGuard],
  },
  {
    path: 'settings/features',
    loadComponent: () =>
      import('./features/app-features/app-features').then(
        (m) => m.AppFeaturesPage,
      ),
    canActivate: [setupGuard],
  },
  {
    path: 'settings',
    loadComponent: () =>
      import('./features/settings/settings').then((m) => m.SettingsPage),
    canActivate: [setupGuard],
  },
  {
    path: 'settings/:section',
    loadComponent: () =>
      import('./features/settings/settings').then((m) => m.SettingsPage),
    canActivate: [setupGuard],
  },
  {
    path: 'help',
    loadComponent: () =>
      import('./features/support/support').then((m) => m.SupportPage),
    data: { doc: 'help' },
  },
  {
    path: 'legal',
    loadComponent: () =>
      import('./features/support/support').then((m) => m.SupportPage),
    data: { doc: 'legal' },
  },
  {
    path: 'about',
    loadComponent: () =>
      import('./features/support/support').then((m) => m.SupportPage),
    data: { doc: 'about' },
  },
  {
    path: 'contact',
    loadComponent: () =>
      import('./features/support/support').then((m) => m.SupportPage),
    data: { doc: 'contact' },
  },
  { path: '**', redirectTo: '' },
];
