# Loser Tracker

An Android app for daily calories, weight and waist. It shares Habby's Supabase
project and login.

## Install

Download `release/loser-tracker-1.10.0.apk` on the phone and open it. Android
will ask to allow installing apps from your browser or file manager the first
time. Later versions install over the top and keep you signed in.

## One-time Supabase step

Run `../supabase_migrations/add_waist_to_daily_health.sql` in the Supabase SQL
editor. It adds a `waist` column; everything else reuses Habby's tables:

| What | Where |
| --- | --- |
| Food items per day | `daily_health.meals` (same shape Habby used) |
| Weight, waist | `daily_health.weight`, `daily_health.waist` |
| Saved foods | `saved_meals` |
| Limits, fine emails, fine history | `app_settings.settings_data.loser_tracker` |
| Sent fine emails (once each) | `habit_alert_log` |

Fine emails go through Habby's `/api/send-accountability-email` on
`habby-gitty.vercel.app`, so Brevo needs no extra setup.

## How fines work

Months are 4-week blocks from the start Monday in Settings (30 Nov 2026 by
default). Daily and weekly limits are colour guides only. A month that ends
over the monthly limit owes calories over × ₹10 (configurable). The next month
is its recovery month: each calorie it ends under the limit wipes ₹10 off.
Whatever is left is emailed to the chosen people the first time the app is
opened after the recovery month ends. Being under never builds a balance.
Weekly limits are a guide only; there are no daily limits.

## Expected weight

`src/lib/weightModel.ts`. Burn = Mifflin-St Jeor BMR (height, age, weight,
sex from Settings) × 1.375 + a learned correction; each day's calories eaten
minus burned move the weight by 1 kg per 7,700 kcal. An extended Kalman
filter tracks weight and the correction across weigh-ins, filling unlogged
days with nearby averages at higher uncertainty, and picks the weigh-in noise
by likelihood around a ±0.6 kg prior. The Body tab shows today's expected
weight, the model's one-step guesses against each weigh-in, and a forecast
band to the end of the month at your weekly limit and at your recent pace.

## Reading voice notes

`src/lib/transcriber.worker.ts` runs Whisper base on the phone. The model
(77 MB) is fetched once from Hugging Face when asked for and then works
offline; audio never leaves the phone. Saved food names are given to it as a
hint, and `src/lib/foodMatch.ts` finds them in the text by spelling and sound.

## Build

Needs Node 20+, JDK 21 and the Android SDK (platform 35).

```sh
npm install
npm test                 # fine, voice and calendar logic
npm run apk              # → android/app/build/outputs/apk/release
```

The project's signing key is `android/keystore/loser-tracker.jks`. Keep using
it, or Android will refuse to install a new APK over the old one.
