# Dhulai Receipt

A phone-first web app for a hostel laundry. The launderer records every handover (tag number, customer, item counts, one bundle photo, damage flags) in under 30 seconds and sends the customer a WhatsApp receipt link. The record locks once sent. The customer can confirm it without installing anything, gets a "ready" message, and the count is checked again at pickup.

## Stack
React + Vite + Tailwind, Supabase (database, photo storage, login), hosted on Vercel.

## Setup
1. Supabase: create a project, then in SQL Editor run `supabase/schema.sql`, then each file in `supabase/migrations/` in order.
   In Authentication > Sign In / Providers, turn on anonymous sign-ins and turn off "Confirm email".
2. Copy `.env.example` to `.env` and fill in the Project URL and anon key.
3. `npm install` then `npm run dev`.

## Tests (build evals)
- `npm test`: logic tests (phone format, tag numbers, WhatsApp messages, search, Hindi labels).
- `npm run test:db`: database rule tests on a throwaway local Postgres (locking, server time, forward-only status, shop isolation, demo isolation, receipt privacy).

## Known limits (prototype)
- WhatsApp messages open pre-filled; the launderer still taps Send (no WhatsApp Business API).
- Photos are stored at unguessable public URLs so the receipt page can show them without login.

## Demo photos
The demo shop's sample photos (`/demo/*.svg` in the database seed) are redirected by `vercel.json`
to realistic sample photos stored in Supabase Storage (`photos/<demo shop>/sample/*.jpg`).
Running locally without Vercel, the simple SVG drawings in `public/demo/` are shown instead.
