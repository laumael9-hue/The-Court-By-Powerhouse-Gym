// All venue facts live here so they're easy to swap once the owner confirms them.
// Anything marked PLACEHOLDER is a guess, not real info from the venue.

export const venue = {
  name: "The Court by Powerhouse Gym",
  city: "Cebu, Philippines",
  timeZone: "Asia/Manila", // every date/time in the app uses Manila time

  address: "Address to be confirmed, Cebu City", // PLACEHOLDER
  mapsUrl: "https://maps.google.com/?q=Cebu+City", // PLACEHOLDER
  facebookUrl: "https://facebook.com/", // PLACEHOLDER
  phone: "+63 900 000 0000", // PLACEHOLDER

  // Hours use a 0-24 clock. 24 means midnight at the end of the day.
  openHour: 6, // PLACEHOLDER: 6:00 AM
  closeHour: 24, // PLACEHOLDER: 12:00 MN

  dayRate: 400, // PLACEHOLDER: ₱ per hour
  nightRate: 500, // PLACEHOLDER: ₱ per hour
  nightStartHour: 18, // PLACEHOLDER: night rate starts at 6 PM
} as const;
