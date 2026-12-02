/** Facts about the site that several specs share. Defined once, here. */

/**
 * The Hotelogix booking-engine URL that /book redirects to. Hotelogix rejects visitors whose
 * Referer is not the hotel's own domain, so /book and its fallback link must send no Referer.
 */
/**
 * Every primary Book Now button goes to our own /book page, in the same tab. /book embeds the
 * Hotelogix engine. Keep in step with BOOKING_URL in apps/landing-pages/site-config.js.
 */
export const BOOKING_URL = '/book';

export const HOTELOGIX_URL =
  'https://booking.staygrid.com/webv2/index/home/c/WWhSOTFXNlQvRUhodTdsRDlYNCtKUzZXNjhka3BiZU9ObzJ3dEJTdWhMZDlWVU0yNTQ3WHlRSUt4NjA4QU5lODdYbkZDNkFRZkwrUUlpU1pUUU11UkJJQTBKRzM2a0hkZkRObDcwZ1FaVGRtdm9wNlFQa1pyZ2had3A3SXFwM2s/language/en';
