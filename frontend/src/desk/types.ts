export interface GuestRow {
  id: string; guest_code: string | null; full_name: string; phone_e164: string | null; email: string | null;
  notes: string | null; tags: string[] | null; source: string | null; created_at: string; last_seen_at: string | null;
}
export interface RoomRow {
  id: string; property_id: string | null; room_number: string; room_type: string | null; capacity: number | null;
  status: string | null; nightly_rate_minor: number | null; currency: string | null;
}
export interface ReservationRow {
  id: string; guest_id: string | null; room_id: string | null; property_id: string | null; confirmation_code: string | null;
  status: string; source: string | null; arrival_date: string; departure_date: string; adults: number | null; children: number | null;
  total_amount_minor: number | null; discount_amount_minor: number | null; discount_reason: string | null; currency: string | null; created_at: string;
}
export interface FolioRow { id: string; stay_id: string; status: string | null; currency: string | null; deposit_held: number | string | null }
export interface FolioItemRow { id: string; folio_id: string; label: string | null; amount: number | string; item_type: string }
export interface PaymentRow {
  id: string; folio_id: string; property_id?: string | null; method: string | null; amount: number | string; status: string; provider: string | null; created_at: string;
}
export interface ReceiptRow { id: string; stay_id: string; receipt_no: string; seal_hash: string; issued_at: string; snapshot: Record<string, unknown> | null }
export interface DeliveryRow { id: string; receipt_id: string; channel: string; status: string; sent_at: string | null }
export interface EventRow { id: string; event_type: string; entity_type: string | null; entity_id: string | null; summary: string | null; created_at: string }

export interface DeskData {
  organizationId: string;
  guests: GuestRow[];
  rooms: RoomRow[];
  reservations: ReservationRow[];
  folios: FolioRow[];
  items: FolioItemRow[];
  payments: PaymentRow[];
  receipts: ReceiptRow[];
  deliveries: DeliveryRow[];
  events: EventRow[];
  /** Tables that failed to load (message by table). RLS-filtered tables load as empty, not as errors. */
  errors: Record<string, string>;
  /** Tables that returned exactly the row limit, so older rows may be missing. */
  truncated: string[];
}

export interface CallRow {
  id: string; direction: string | null; status: string; caller_e164: string | null; called_e164: string | null; guest_name: string | null;
  started_at: string | null; answered_at: string | null; ended_at: string | null; duration_seconds: number | null; outcome: string | null; summary: string | null;
}
export interface PhoneNumberRow { id: string; phone_e164: string; label: string | null; verification_status: string | null; status: string | null }
export interface RouteRow { id: string; phone_number_id: string; receptionist_instance_id: string; channel: string | null; priority: number | null; is_enabled: boolean }
export interface ReceptionistRow { id: string; display_name: string; description: string | null; status: string | null; greeting: string | null; language_code: string | null; timezone: string | null }
export interface BusinessRow {
  business_type: string | null; display_name: string | null; legal_name: string | null; description: string | null; contact_email: string | null;
  contact_phone_e164: string | null; website_url: string | null; country_code: string | null; timezone: string | null; currency: string | null; city: string | null; region: string | null;
}
export interface PropertyRow {
  id: string; name: string; vertical: string | null; property_type: string | null; listing_type: string | null; status: string | null; city: string | null;
  region: string | null; is_available: boolean | null; nightly_price_minor: number | null; guest_capacity: number | null; bedrooms: number | null; bathrooms: number | null;
}
/** Workspace-level records used by Calls, Properties and Settings. */
export interface SetupData {
  organizationId: string; calls: CallRow[]; phoneNumbers: PhoneNumberRow[]; routes: RouteRow[]; receptionists: ReceptionistRow[];
  business: BusinessRow | null; properties: PropertyRow[]; errors: Record<string, string>; truncated: string[];
}
