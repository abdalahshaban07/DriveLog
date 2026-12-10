# Around

Macrostructure: page header → fuel/charge segment → either a location finder or a Google map.

- The map is a local SVG radar drawn from the station list (no Google embed); the "see on Google" link opens Maps with the same query.
- Geolocation only after the CTA. A denied fix stays on the finder with an error.
- Area search geocodes a name, then opens the same map. Changing place returns to the finder.
- No station cards. Google draws the pins; this page does not read them back.
