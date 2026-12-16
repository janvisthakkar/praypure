# PrayPure Connect for Android and iOS

The mobile app uses Expo and React Native with the existing Supabase project.
The pilot covers sign-in, the product catalogue and order history. The
standard-price booking workflow uses the existing atomic booking function.

## Development

Use Node.js 22 or newer. From the `mobile` directory, run `npm ci`. Copy
`.env.example` to `.env.local` and set the Supabase project URL and its
publishable key. Never place a database password, service-role key, or secret
API key in the app environment.

Run `npm run typecheck` to check TypeScript. Run `npm run android` with an
Android SDK and a connected device or emulator. For a local iOS build, run
`npm run ios` on macOS with Xcode.

## Internal distribution

The `preview` EAS profile produces an Android APK and configures iOS ad hoc
distribution. EAS builds use an authorized Expo project. An installable iOS
preview also requires Apple signing and a provisioned device. Keep the
application identifiers consistent with any existing store listings before
signing a distribution build.

Use the Expo project's Preview environment to provide
`EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for cloud
builds. Register the target iPhone with the authorized Expo project using
`eas device:create`, then build with `eas build --platform ios --profile preview`.
On a Mac, Xcode Personal Team can also sign a short-lived build for a personal
device.

Keep `EXPO_PUBLIC_ORDER_BOOKING_ENABLED=false` in distributed previews.
After the production backup and restore rehearsal, apply the booking gate
migration and complete authenticated acceptance tests. New bookings require
both the mobile rollout setting and an explicit JSON Boolean `true` at
`business_settings.order_booking_enabled` in the database. The migration
defaults to blocking new bookings. Only public Supabase configuration belongs
in the mobile client.

The historical sales import, GPS, offline order sync, negotiated pricing,
fulfillment, finance and payroll are tracked separately from this pilot.
