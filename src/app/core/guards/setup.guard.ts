import { CanActivateFn, Router } from '@angular/router';
import { inject } from '@angular/core';
import { Db } from '../../data/db';
import { isNative } from '../platform';

/**
 * Redirects to /welcome when no car exists. Whoever installed the app has already
 * decided, so the phone app opens on setup, where a backup can be restored.
 */
export const setupGuard: CanActivateFn = () => {
  const db = inject(Db);
  const router = inject(Router);
  if (!db.ready()) {
    return true;
  }
  if (!db.car()) {
    return router.createUrlTree([isNative() ? '/setup' : '/welcome']);
  }
  return true;
};

export const setupPageGuard: CanActivateFn = () => {
  const db = inject(Db);
  const router = inject(Router);
  if (!db.ready()) {
    return true;
  }
  if (db.car()) {
    return router.createUrlTree(['/']);
  }
  return true;
};
