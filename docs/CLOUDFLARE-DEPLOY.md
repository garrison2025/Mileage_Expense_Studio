# Cloudflare Pages Deployment Guide

## Build Settings (USD 0 Free Tier)
- **Production domain**: `https://mileageexpense.com` (preview host `https://mileage-expense-studio.pages.dev` remains isolated with `X-Robots-Tag: noindex, nofollow`)
- **Contact email**: `contact@mileageexpense.com`
- **Repository**: `https://github.com/garrison2025/Mileage_Expense_Studio`
- **Production branch**: `main`
- **Framework preset**: `Astro`
- **Build command**: `npm run build`
- **Build output directory**: `dist`
- **Node version**: `22` (set env var `NODE_VERSION=22`)
- **Database / Paid APIs**: None (100% static + browser-local IndexedDB)

## Analytics & Indexing Baseline
- Enable **Cloudflare Web Analytics** on the production custom domain only (disable on preview branches).
- Verify the production domain in **Google Search Console** and submit `https://<domain>/sitemap.xml`.
- **GA4**: OFF by default (`N/A`).
- **Advertising**: Disabled for initial launch. Never load ads inside editing, history, backup, or `/private/` routes.

## Pre-Domain Purchase Gate
Per `Website-Starter-Standard` (`AGENTS.md` owner directive 2026-12-15), do not purchase or switch a custom domain until all core functional, calculation, export, and SEO checks pass. Preview hostnames (`*.pages.dev`) should remain isolated from production analytics.
