import { describe, expect, it } from 'vitest';
import { hasVoiceFill, parseVoiceFill } from './voice-fill-parser';

describe('voice-fill-parser', () => {
  it('reads English liters and distance', () => {
    const v = parseVoiceFill('40 liters and 500 kilometers');
    expect(v.liters).toBe(40);
    expect(v.distanceKm).toBe(500);
    expect(hasVoiceFill(v)).toBe(true);
  });

  it('reads decimals, km, and a petrol grade', () => {
    const v = parseVoiceFill('put in 35.5 litres, drove 420 km, petrol 95');
    expect(v.liters).toBe(35.5);
    expect(v.distanceKm).toBe(420);
    expect(v.fuelGrade).toBe('gasoline95');
  });

  it('reads Arabic-Indic digits with Arabic units and grade', () => {
    const v = parseVoiceFill('٤٠ لتر و ٥٠٠ كيلومتر بنزين ٩٥');
    expect(v.liters).toBe(40);
    expect(v.distanceKm).toBe(500);
    expect(v.fuelGrade).toBe('gasoline95');
  });

  it('reads Arabic short km and maps solar to the selectable diesel-grade', () => {
    const v = parseVoiceFill('٣٥ لتر، ٤٢٠ كم، سولار');
    expect(v.liters).toBe(35);
    expect(v.distanceKm).toBe(420);
    expect(v.fuelGrade).toBe('solar');
  });

  it('reads a grade-only utterance', () => {
    expect(parseVoiceFill('بنزين ٩٢').fuelGrade).toBe('gasoline92');
    expect(parseVoiceFill('diesel').fuelGrade).toBe('solar');
    expect(parseVoiceFill('95 octane').fuelGrade).toBe('gasoline95');
  });

  it('accepts a decimal comma', () => {
    expect(parseVoiceFill('35,5 liters').liters).toBe(35.5);
  });

  it('reads the unit before the number too', () => {
    const v = parseVoiceFill('لتر ٤٠ وكيلومتر ٥٠٠');
    expect(v.liters).toBe(40);
    expect(v.distanceKm).toBe(500);
  });

  it('ignores numbers without a unit', () => {
    const v = parseVoiceFill('I drove 500 today');
    expect(v.distanceKm).toBeUndefined();
    expect(hasVoiceFill(v)).toBe(false);
  });

  it('drops implausible volumes and distances', () => {
    expect(parseVoiceFill('1000 liters').liters).toBeUndefined();
    expect(parseVoiceFill('0 liters').liters).toBeUndefined();
    expect(parseVoiceFill('999999 km').distanceKm).toBeUndefined();
  });

  it('returns empty for silence or unrelated speech', () => {
    expect(hasVoiceFill(parseVoiceFill(''))).toBe(false);
    expect(hasVoiceFill(parseVoiceFill('hello how are you'))).toBe(false);
  });

  it('does not read a per-liter price as the volume', () => {
    const v = parseVoiceFill('40 liters, price per liter 13.5');
    expect(v.liters).toBe(40);
    expect(parseVoiceFill('سعر اللتر ١٣٫٥').liters).toBeUndefined();
  });

  it('does not read an odometer value as trip distance', () => {
    const v = parseVoiceFill('40 liters, odometer 45000 km');
    expect(v.liters).toBe(40);
    expect(v.distanceKm).toBeUndefined();
    expect(parseVoiceFill('عداد ٤٥٠٠٠ كم').distanceKm).toBeUndefined();
  });

  it('reads comma thousands as one number', () => {
    expect(parseVoiceFill('drove 1,200 km').distanceKm).toBe(1200);
  });
});
describe('voice-fill-parser: amount paid and odometer', () => {
  it('reads the amount he paid as a cost, not as a volume', () => {
    const v = parseVoiceFill('٤٠ لتر بنزين ٩٥ بـ ٥٠٠ جنيه');
    expect(v.liters).toBe(40);
    expect(v.cost).toBe(500);
    expect(v.fuelGrade).toBe('gasoline95');
  });

  it('reads a bare "بـ" amount and an English total', () => {
    expect(parseVoiceFill('حطيت 40 لتر بـ 500').cost).toBe(500);
    expect(parseVoiceFill('40 liter 500 EGP').cost).toBe(500);
  });

  it('does not read a per-liter price as the amount paid', () => {
    expect(parseVoiceFill('40 لتر، سعر اللتر 13.5 جنيه').cost).toBeUndefined();
  });

  it('reads the odometer reading the form needs', () => {
    const v = parseVoiceFill('٤٠ لتر، العداد ٥٢٣٠٠');
    expect(v.liters).toBe(40);
    expect(v.odometerKm).toBe(52300);
    expect(v.distanceKm).toBeUndefined();
    expect(parseVoiceFill('40 liters, odometer 45000 km').odometerKm).toBe(45000);
  });

  it('reads spoken number words and compound numbers', () => {
    expect(parseVoiceFill('أربعين لتر بنزين ٩٢')).toMatchObject({ liters: 40 });
    expect(parseVoiceFill('خمسة وأربعين لتر').liters).toBe(45);
  });

  it('keeps the last try when he corrects himself', () => {
    expect(parseVoiceFill('40 لتر، لأ 45 لتر').liters).toBe(45);
  });
});
