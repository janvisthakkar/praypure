// Android and iOS bundles. Web uses bookingFlag.web.ts and stays off.
// Anything other than an explicit "false" keeps phone booking on, including a
// release build that did not load .env. EXPO_PUBLIC_ORDER_BOOKING_ENABLED=false
// is the only way to ship a phone build with booking hidden.
export const bookingEnabled = process.env.EXPO_PUBLIC_ORDER_BOOKING_ENABLED !== 'false';
