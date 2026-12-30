package io.github.abdalahshaban07.drivelog;

import java.time.LocalDate;
import java.time.chrono.HijrahDate;
import java.time.temporal.ChronoField;

/**
 * Which occasion a day belongs to. Hijri dates are the calculated Umm al-Qura calendar,
 * so they may be a day away from the moon seen in Egypt.
 */
final class Seasons {

    static final String NONE = "normal";

    private Seasons() {}

    static String of(LocalDate day) {
        // Ramadan shows three days ahead.
        if (hijri(day, ChronoField.MONTH_OF_YEAR) == 9 || hijri(day.plusDays(3), ChronoField.MONTH_OF_YEAR) == 9) {
            return "ramadan";
        }
        int hijriMonth = hijri(day, ChronoField.MONTH_OF_YEAR);
        int hijriDate = hijri(day, ChronoField.DAY_OF_MONTH);
        if (hijriMonth == 10 && hijriDate <= 3) {
            return "fitr";
        }
        // From the day of Arafah to the fourth day of the feast.
        if (hijriMonth == 12 && hijriDate >= 9 && hijriDate <= 13) {
            return "adha";
        }
        if (hijriMonth == 3 && hijriDate >= 6 && hijriDate <= 12) {
            return "mawlid";
        }
        LocalDate spring = shamElNessim(day.getYear());
        if (day.equals(spring) || day.equals(spring.minusDays(1))) {
            return "spring";
        }
        int month = day.getMonthValue();
        int date = day.getDayOfMonth();
        if (month == 10 && date >= 4 && date <= 6) {
            return "october";
        }
        // From before the western Christmas to the Coptic one.
        if ((month == 12 && date >= 20) || (month == 1 && date <= 7)) {
            return "christmas";
        }
        return NONE;
    }

    private static int hijri(LocalDate day, ChronoField field) {
        return HijrahDate.from(day).get(field);
    }

    /** The Monday after Coptic Easter. Right until 2099: then the calendars drift one more day. */
    static LocalDate shamElNessim(int year) {
        int d = (19 * (year % 19) + 15) % 30;
        int e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7;
        int f = d + e + 114;
        return LocalDate.of(year, f / 31, (f % 31) + 1).plusDays(13 + 1);
    }
}
