/**
 * Central site origin & indexing configuration.
 *
 * Until a custom domain is purchased and connected to Cloudflare Pages:
 * - SITE_ORIGIN defaults to the live Cloudflare Pages preview host.
 * - IS_PREVIEW_HOST is true whenever SITE_ORIGIN ends with ".pages.dev",
 *   which automatically outputs `noindex, nofollow` and Disallow in robots.txt
 *   so search engines do not index preview URLs or point canonicals to a non-existent domain.
 *
 * When your custom domain is ready, set PUBLIC_SITE_ORIGIN="https://yourdomain.com"
 * (in Cloudflare Pages environment variables or directly as the default below).
 */
export const SITE_ORIGIN = (
  import.meta.env.PUBLIC_SITE_ORIGIN || 'https://mileageexpense.com'
).replace(/\/+$/, '');

export const CONTACT_EMAIL = 'contact@mileageexpense.com';

export const IS_PREVIEW_HOST = /\.pages\.dev$/i.test(new URL(SITE_ORIGIN).hostname);
