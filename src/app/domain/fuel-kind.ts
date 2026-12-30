import type { FillUp } from './models';

/**
 * Natural gas is sold by the cubic meter. A gas fill is a fill-up like any other, with
 * its cubic meters in `liters`, so money and distance count it. Anything that adds up
 * liters or speaks of L/100 km must leave it out.
 */
export function isGas(fill: Pick<FillUp, 'fuelGrade'>): boolean {
  return fill.fuelGrade === 'cng';
}

export function liquidFills(fills: readonly FillUp[]): FillUp[] {
  return fills.filter((fill) => !isGas(fill));
}
