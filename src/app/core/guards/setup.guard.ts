import { CanActivateFn, Router } from '@angular/router';
import { inject } from '@angular/core';
import { Db } from '../../data/db';
import { isNative } from '../platform';

/**
 * Redirects to /welcome when no car exists. Records that are there but cannot be
 * opened go to setup instead, where they can be tried again or restored.
 */
export const setupGuard: CanActivateFn = () => {
  const db = inject(Db);
  const router = inject(Router);
  if (!db.ready()) {
    return true;
  }
  if (!db.car()) {
    return router.createUrlTree([isNative() && db.error() !== null ? '/setup' : '/welcome']);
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
