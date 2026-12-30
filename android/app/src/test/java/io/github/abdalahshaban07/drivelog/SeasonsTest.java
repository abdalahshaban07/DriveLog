package io.github.abdalahshaban07.drivelog;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.time.LocalDate;
import org.junit.Test;

public class SeasonsTest {

    /** Every day from the first to the last, and not the day on either side. */
    private static void lasts(String name, String first, String last) {
        LocalDate from = LocalDate.parse(first);
        LocalDate to = LocalDate.parse(last);
        for (LocalDate day = from; !day.isAfter(to); day = day.plusDays(1)) {
            assertEquals(day.toString(), name, Seasons.of(day));
        }
        assertTrue(first, !name.equals(Seasons.of(from.minusDays(1))));
        assertTrue(last, !name.equals(Seasons.of(to.plusDays(1))));
    }

    @Test
    public void everyOccasionOf2027() {
        lasts("christmas", "2026-12-20", "2027-01-07");
        lasts("ramadan", "2027-02-05", "2027-03-08");
        lasts("fitr", "2027-03-09", "2027-03-11");
        lasts("spring", "2027-05-02", "2027-05-03");
        lasts("adha", "2027-05-15", "2027-05-19");
        lasts("mawlid", "2027-08-08", "2027-08-14");
        lasts("october", "2027-10-04", "2027-10-06");
        lasts("christmas", "2027-12-20", "2028-01-07");
    }

    @Test
    public void shamElNessimMovesWithEaster() {
        assertEquals(LocalDate.parse("2024-05-06"), Seasons.shamElNessim(2024));
        assertEquals(LocalDate.parse("2025-04-21"), Seasons.shamElNessim(2025));
        assertEquals(LocalDate.parse("2026-04-13"), Seasons.shamElNessim(2026));
    }

    /** A day whose icon is missing would leave the app without one. */
    @Test
    public void everyDayHasAnIconInTheManifest() throws Exception {
        String manifest = new String(
            Files.readAllBytes(Paths.get("src/main/AndroidManifest.xml")),
            StandardCharsets.UTF_8
        );
        LocalDate last = LocalDate.parse("2060-12-31");
        for (LocalDate day = LocalDate.parse("2026-01-01"); !day.isAfter(last); day = day.plusDays(1)) {
            String name = Seasons.of(day);
            assertTrue(name, AppIcon.ALL.contains(name));
            assertTrue(name, manifest.contains("android:name=\".icon." + name + "\""));
        }
    }
}
