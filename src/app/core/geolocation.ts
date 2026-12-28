import { registerPlugin } from '@capacitor/core';
import type { GeolocationPlugin } from '@capacitor/geolocation';

/**
 * The same plugin @capacitor/geolocation registers. Its own entry file also loads
 * a location button of 240 kB that no screen here has. Android only: the website
 * asks the browser. Import it lazily.
 */
export const Geolocation = registerPlugin<GeolocationPlugin>('Geolocation');
