# Ecommerce

Ecommerce is a multi-vendor ecommerce platform built with Next.js and Firebase, using fixed-price product listings.

## Stack

- Next.js App Router
- TypeScript
- Firebase Authentication
- Firestore
- Firebase Storage

## Scripts

- `npm run dev`
- `npm run build`
- `npm run start`
- `npm run lint`

## Environment

Copy `.env.local.example` to `.env.local` and fill in your Firebase project values.

## Firebase Config Files

The repo keeps Firebase rules and indexes in source control:

- `firebase.json`
- `firestore.rules`
- `firestore.indexes.json`
- `storage.rules`

These files are currently evolving from the original listing collections toward the multi-vendor ecommerce model described in `ecommerce-spec.md`.
