# Tennis Duo

Tennis Duo tracks 1v1 tennis scores between two players with live sync using Firebase (Anonymous Auth + Firestore).

## Getting started

Prereqs: Node.js and npm installed.

```sh
npm i
npm run dev
```

## Environment variables

Create a `.env.local` file with either Next.js-style or Vite-style environment variables (both are supported):

```env
# Next.js style (preferred)
NEXT_PUBLIC_FIREBASE_API_KEY=...
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=...
NEXT_PUBLIC_FIREBASE_PROJECT_ID=...
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=...
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=...
NEXT_PUBLIC_FIREBASE_APP_ID=...

# or Vite style
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_STORAGE_BUCKET=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
```

## Data model

- Collection `rooms` → document `dhwanish-raj`
  - `players`: `{ p1: "Dhwanish", p2: "Raj" }`
  - `totals`: `{ p1: number, p2: number }`
  - `daily`: `{ YYYY-MM-DD: { p1: number, p2: number } }`
  - Subcollection `matches` (ordered by `createdAt desc`) with fields `{ winnerId: 'p1'|'p2', notes: string, createdAt: serverTimestamp }`

