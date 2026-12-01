# VELLARA live room allocation event contract

This contract connects the receptionist allocation workflow to the Owner Desk's compact live room map. The desk reads the existing `rooms`, `reservations`, and `activity_events` tables. No demo room records or synthetic allocation states should be written.

## Event stream

The receptionist backend writes the following records to `public.activity_events` for the active organization:

| event_type | When to write | Required metadata |
| --- | --- | --- |
| `room_allocation_started` | The receptionist begins checking/selecting a room for a specific reservation. | `allocation_id`, `reservation_id` |
| `room_allocation_room_selected` | A candidate room becomes the current room being allocated. | `allocation_id`, `reservation_id`, `room_id` |
| `room_allocation_completed` | The room is successfully assigned and the reservation is updated with that `room_id`. | `allocation_id`, `reservation_id`, `room_id` |
| `room_allocation_cancelled` | The allocation attempt is abandoned or fails and is no longer active. | `allocation_id`, `reservation_id`, optional `reason` |

Every event must set `organization_id`, `event_type`, `summary`, `metadata`, and `created_at`. Use the same UUID `allocation_id` for the complete attempt. Keep the reservation's `room_id` as the source of truth after successful assignment. Do not mark a room booked merely because it was considered; only a persisted reservation assignment or a non-available room status should make it unavailable.

## Live desk behavior

- The strip is hidden unless there is an unfinished allocation attempt.
- It appears between the existing hero and the two-column desk, not inside either operational column.
- Each room is a compact 27px tile labelled with its real `room_number`.
- Available rooms use the warm neutral fill, booked/unavailable rooms use gold, and the currently selected allocation room uses solid army green.
- Room changes and allocation events arrive through Supabase Realtime. The desk also refreshes from the database, so a missed event does not become permanent UI state.
- Completing or cancelling an allocation hides the strip. The normal room inventory remains in the room-management area.
- Empty room inventory stays empty. The UI must never fabricate R1/R2 or example bookings.

## Operational safety

The receptionist service must only emit events for an authenticated organization and a real reservation. Before completing an allocation, it must validate that the room belongs to the same organization and is available for the reservation dates, then persist `reservations.room_id`. Concurrent allocation attempts must be serialized or revalidated server-side to prevent two guests receiving the same room.
