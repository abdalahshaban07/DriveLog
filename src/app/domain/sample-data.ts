import { todayDateOnly } from './dues';
import type { PublicHoliday } from './holidays';
import type { Car, FillUp, Maintenance, PartOverride } from './models';
import {
  ROUTINE_CHECK_PART_ID,
  SYSTEM_BRAKE_PADS_ID,
  SYSTEM_ENGINE_OIL_ID,
  SYSTEM_TIRES_ID,
} from './part-catalog';

export const SAMPLE_CAR_ID = 'sample-car';

/** Demo holiday ~4 days out so discovery always shows the nudge. */
export function sampleDiscoveryHoliday(
  today: string,
  localName: string,
  daysAhead = 4,
): PublicHoliday {
  const d = new Date(`${today}T12:00:00`);
  d.setDate(d.getDate() + daysAhead);
  return { date: d.toISOString().slice(0, 10), localName };
}

/** Deterministic demo dataset for first-run explore mode. */
export function buildSampleDataset(now = new Date()): {
  car: Car;
  fillUps: FillUp[];
  maintenance: Maintenance[];
  partOverrides: PartOverride[];
} {
  /** Every row hangs off today, so the demo never holds a fill-up from the future. */
  const daysFromNow = (days: number) =>
    todayDateOnly(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));
  const ago = (days: number) => daysFromNow(-days);

  // ponytail: due/license within 14d so holiday nudges show in discovery
  const dueSoonDate = daysFromNow(10);
  const licenseSoonDate = daysFromNow(12);

  const car: Car = {
    id: SAMPLE_CAR_ID,
    nickname: 'Demo Hatch',
    initialOdometer: 42000,
    currentOdometer: 45540,
    tankCapacityLiters: 45,
    licenseExpiry: licenseSoonDate,
    maintenanceBudgetMonthly: 2500,
    reserveTargetMonthly: 3000,
    maintenanceReserveBalance: 1800,
    maintenanceCurrency: 'EGP',
    createdAt: `${ago(172)}T08:00:00.000Z`,
    updatedAt: `${ago(3)}T08:00:00.000Z`,
  };

  const fills: Omit<FillUp, 'id' | 'createdAt' | 'updatedAt'>[] = [
    { odometer: 42240, liters: 38, cost: 532, tankFull: true, fuelGrade: 'gasoline92', unitPrice: 14, date: ago(165), placeLabel: 'Shell Downtown', distanceKm: 240 },
    { odometer: 42510, liters: 36, cost: 504, tankFull: true, fuelGrade: 'gasoline92', unitPrice: 14, date: ago(152), placeLabel: 'Total Midtown', distanceKm: 270 },
    { odometer: 42780, liters: 40, cost: 600, tankFull: true, fuelGrade: 'gasoline95', unitPrice: 15, date: ago(139), placeLabel: 'BP Ring Road', distanceKm: 270 },
    { odometer: 43040, liters: 35, cost: 490, tankFull: true, fuelGrade: 'gasoline92', unitPrice: 14, date: ago(126), placeLabel: 'Shell Downtown', distanceKm: 260 },
    { odometer: 43300, liters: 37, cost: 555, tankFull: true, fuelGrade: 'gasoline95', unitPrice: 15, date: ago(113), placeLabel: 'Mobil East', distanceKm: 260 },
    { odometer: 43560, liters: 34, cost: 476, tankFull: true, fuelGrade: 'gasoline92', unitPrice: 14, date: ago(100), placeLabel: 'Total Midtown', distanceKm: 260 },
    { odometer: 43820, liters: 39, cost: 585, tankFull: true, fuelGrade: 'gasoline95', unitPrice: 15, date: ago(88), placeLabel: 'Shell Downtown', distanceKm: 260 },
    { odometer: 44080, liters: 36, cost: 504, tankFull: true, fuelGrade: 'gasoline92', unitPrice: 14, date: ago(75), placeLabel: 'BP Ring Road', distanceKm: 260 },
    { odometer: 44340, liters: 38, cost: 570, tankFull: true, fuelGrade: 'gasoline95', unitPrice: 15, date: ago(62), placeLabel: 'Mobil East', distanceKm: 260 },
    { odometer: 44590, liters: 33, cost: 462, tankFull: true, fuelGrade: 'gasoline92', unitPrice: 14, date: ago(49), placeLabel: 'Shell Downtown', distanceKm: 250 },
    { odometer: 44840, liters: 35, cost: 525, tankFull: true, fuelGrade: 'gasoline95', unitPrice: 15, date: ago(37), placeLabel: 'Total Midtown', distanceKm: 250 },
    { odometer: 45060, liters: 32, cost: 448, tankFull: true, fuelGrade: 'gasoline92', unitPrice: 14, date: ago(26), placeLabel: 'BP Ring Road', distanceKm: 220 },
    { odometer: 45300, liters: 34, cost: 510, tankFull: true, fuelGrade: 'gasoline95', unitPrice: 15, date: ago(14), placeLabel: 'Shell Downtown', distanceKm: 240 },
    { odometer: 45540, liters: 33, cost: 462, tankFull: true, fuelGrade: 'gasoline92', unitPrice: 14, date: ago(3), placeLabel: 'Mobil East', distanceKm: 240 },
  ];

  const fillUps: FillUp[] = fills.map((f, i) => ({
    ...f,
    id: `sample-fill-${i + 1}`,
    carId: SAMPLE_CAR_ID,
    currency: 'EGP',
    createdAt: `${f.date}T10:00:00.000Z`,
    updatedAt: `${f.date}T10:00:00.000Z`,
  }));

  const maintenance: Maintenance[] = [
    {
      id: 'sample-maint-1',
      carId: SAMPLE_CAR_ID,
      type: 'oil',
      partDefinitionId: SYSTEM_ENGINE_OIL_ID,
      recordType: 'service',
      odometer: 42500,
      cost: 850,
      currency: 'EGP',
      date: ago(152),
      dueKm: 45500,
      createdAt: `${ago(152)}T12:00:00.000Z`,
      updatedAt: `${ago(152)}T12:00:00.000Z`,
    },
    {
      id: 'sample-maint-oil-2',
      carId: SAMPLE_CAR_ID,
      type: 'oil',
      partDefinitionId: SYSTEM_ENGINE_OIL_ID,
      recordType: 'service',
      odometer: 44500,
      cost: 900,
      currency: 'EGP',
      date: ago(54),
      createdAt: `${ago(54)}T12:00:00.000Z`,
      updatedAt: `${ago(54)}T12:00:00.000Z`,
    },
    {
      id: 'sample-maint-2',
      carId: SAMPLE_CAR_ID,
      type: 'tires',
      partDefinitionId: SYSTEM_TIRES_ID,
      recordType: 'replacement',
      odometer: 43800,
      cost: 2200,
      currency: 'EGP',
      date: ago(89),
      createdAt: `${ago(89)}T12:00:00.000Z`,
      updatedAt: `${ago(89)}T12:00:00.000Z`,
    },
    {
      id: 'sample-maint-3',
      carId: SAMPLE_CAR_ID,
      type: 'brakes',
      partDefinitionId: SYSTEM_BRAKE_PADS_ID,
      recordType: 'service',
      odometer: 44900,
      cost: 1400,
      currency: 'EGP',
      date: ago(34),
      dueDate: dueSoonDate,
      condition: 'fair',
      createdAt: `${ago(34)}T12:00:00.000Z`,
      updatedAt: `${ago(34)}T12:00:00.000Z`,
    },
    {
      id: 'sample-maint-routine',
      carId: SAMPLE_CAR_ID,
      type: 'other',
      otherLabel: 'parts.routineCheck',
      partDefinitionId: ROUTINE_CHECK_PART_ID,
      recordType: 'service',
      odometer: 42000,
      cost: 600,
      currency: 'EGP',
      date: ago(171),
      createdAt: `${ago(171)}T12:00:00.000Z`,
      updatedAt: `${ago(171)}T12:00:00.000Z`,
    },
  ];

  const partOverrides: PartOverride[] = [
    {
      id: `${SAMPLE_CAR_ID}:${SYSTEM_ENGINE_OIL_ID}`,
      carId: SAMPLE_CAR_ID,
      partDefinitionId: SYSTEM_ENGINE_OIL_ID,
      active: true,
      userIntervalKm: 5000,
      expectedCost: 900,
      expectedCostCurrency: 'EGP',
      updatedAt: `${ago(3)}T08:00:00.000Z`,
    },
    {
      id: `${SAMPLE_CAR_ID}:${SYSTEM_TIRES_ID}`,
      carId: SAMPLE_CAR_ID,
      partDefinitionId: SYSTEM_TIRES_ID,
      active: true,
      updatedAt: `${ago(3)}T08:00:00.000Z`,
    },
    {
      id: `${SAMPLE_CAR_ID}:${SYSTEM_BRAKE_PADS_ID}`,
      carId: SAMPLE_CAR_ID,
      partDefinitionId: SYSTEM_BRAKE_PADS_ID,
      active: true,
      updatedAt: `${ago(3)}T08:00:00.000Z`,
    },
    {
      id: `${SAMPLE_CAR_ID}:${ROUTINE_CHECK_PART_ID}`,
      carId: SAMPLE_CAR_ID,
      partDefinitionId: ROUTINE_CHECK_PART_ID,
      lastRoutineCheckKm: 42000,
      updatedAt: `${ago(3)}T08:00:00.000Z`,
    },
  ];

  return { car, fillUps, maintenance, partOverrides };
}
