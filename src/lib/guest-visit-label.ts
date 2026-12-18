/** Primary label of a guest visit. Visits registered by room number only have no guest name. */
export function guestVisitLabel(visit: { primaryGuestName: string | null; roomNumber: string }) {
  return visit.primaryGuestName ?? `Kamar ${visit.roomNumber}`;
}
