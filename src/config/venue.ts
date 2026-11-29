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

  // Hours count past midnight so a late close stays simple: 24 = 12 MN, 26 = 2 AM next day.
  openHour: 6, // PLACEHOLDER: 6:00 AM
  closeHour: 26, // Confirmed by owner: closes 2:00 AM

  dayRate: 300, // Confirmed by owner: ₱ per hour, morning/day
  nightRate: 350, // Confirmed by owner: ₱ per hour, night
  nightStartHour: 18, // PLACEHOLDER: night rate assumed to start at 6 PM
  memberRate: 250, // Confirmed by owner: ₱ per hour for Powerhouse Gym members, any time
} as const;
