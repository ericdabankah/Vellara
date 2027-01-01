#!/usr/bin/env bash
set -euo pipefail

# Runs against the disposable local Supabase database created by database-migrations.yml.
# Two independent authenticated PostgreSQL sessions race to assign one room to
# overlapping reservations. Exactly one assignment must commit.

DATABASE_URL="${DATABASE_URL:-postgresql://postgres:postgres@127.0.0.1:54329/postgres}"
ORG_ID="31000000-0000-4000-8000-000000000091"
USER_ID="11000000-0000-4000-8000-000000000091"
PROPERTY_ID="41000000-0000-4000-8000-000000000091"
ROOM_TYPE_ID="51000000-0000-4000-8000-000000000091"
ROOM_ID="61000000-0000-4000-8000-000000000091"
RES_A="71000000-0000-4000-8000-000000000091"
RES_B="71000000-0000-4000-8000-000000000092"
WORK_DIR="$(mktemp -d)"
cleanup() {
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 >/dev/null <<SQL
delete from public.reservations where id in ('$RES_A','$RES_B');
delete from public.audit_log where organization_id='$ORG_ID';
delete from public.rooms where id='$ROOM_ID';
delete from public.room_types where id='$ROOM_TYPE_ID';
delete from public.properties where id='$PROPERTY_ID';
delete from public.organization_modules where organization_id='$ORG_ID';
delete from public.business_profiles where organization_id='$ORG_ID';
delete from public.organization_memberships where organization_id='$ORG_ID';
delete from public.organizations where id='$ORG_ID';
delete from auth.users where id='$USER_ID';
SQL
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 >/dev/null <<SQL
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values ('$USER_ID','authenticated','authenticated','vellara-concurrency-owner@example.invalid','',now(),'{}','{}',now(),now());
insert into public.organizations (id,name,status) values ('$ORG_ID','VELLARA Concurrency Test','active');
insert into public.organization_memberships (organization_id,user_id,role,status)
values ('$ORG_ID','$USER_ID','owner','active');
insert into public.business_profiles (organization_id,business_type,display_name)
values ('$ORG_ID','hotel','VELLARA Concurrency Test');
insert into public.organization_modules (organization_id,module_key,is_enabled)
values ('$ORG_ID','hospitality',true);
insert into public.properties (id,organization_id,vertical,name,slug,nightly_price_minor,status)
values ('$PROPERTY_ID','$ORG_ID','hospitality','Concurrency Test Hotel','concurrency-test-hotel',25000,'active');
insert into public.room_types (id,organization_id,property_id,name,default_capacity,default_nightly_rate_minor)
values ('$ROOM_TYPE_ID','$ORG_ID','$PROPERTY_ID','Standard',3,25000);
insert into public.rooms (id,organization_id,property_id,room_type_id,room_number,room_type,capacity,status,nightly_rate_minor,currency)
values ('$ROOM_ID','$ORG_ID','$PROPERTY_ID','$ROOM_TYPE_ID','C-101','Standard',3,'available',25000,'GHS');
insert into public.reservations (id,organization_id,property_id,confirmation_code,status,source,arrival_date,departure_date,adults,children,currency)
values
('$RES_A','$ORG_ID','$PROPERTY_ID','VL-CONC-A','pending','owner_desk',current_date+10,current_date+12,2,0,'GHS'),
('$RES_B','$ORG_ID','$PROPERTY_ID','VL-CONC-B','pending','owner_desk',current_date+11,current_date+13,2,0,'GHS');
SQL

cat > "$WORK_DIR/session-a.sql" <<SQL
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','$USER_ID',true);
select public.manage_reservation_lifecycle('assign_room','$RES_A',null,null,null,null,null,'$ROOM_ID');
\\! touch $WORK_DIR/session-a-holds-lock
select pg_sleep(2);
commit;
SQL

cat > "$WORK_DIR/session-b.sql" <<SQL
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','$USER_ID',true);
select public.manage_reservation_lifecycle('assign_room','$RES_B',null,null,null,null,null,'$ROOM_ID');
commit;
SQL

set +e
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$WORK_DIR/session-a.sql" >"$WORK_DIR/a.log" 2>&1 &
PID_A=$!
for _ in $(seq 1 100); do
  [[ -f "$WORK_DIR/session-a-holds-lock" ]] && break
  sleep 0.05
done
if [[ ! -f "$WORK_DIR/session-a-holds-lock" ]]; then
  echo "Session A did not reach the lock-holding point."
  cat "$WORK_DIR/a.log"
  exit 1
fi
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$WORK_DIR/session-b.sql" >"$WORK_DIR/b.log" 2>&1 &
PID_B=$!
wait "$PID_A"; STATUS_A=$?
wait "$PID_B"; STATUS_B=$?
set -e

if [[ "$STATUS_A" -eq 0 && "$STATUS_B" -ne 0 ]]; then
  WINNER="$RES_A"
  LOSER_LOG="$WORK_DIR/b.log"
elif [[ "$STATUS_B" -eq 0 && "$STATUS_A" -ne 0 ]]; then
  WINNER="$RES_B"
  LOSER_LOG="$WORK_DIR/a.log"
else
  echo "Expected exactly one successful room assignment; got session A=$STATUS_A session B=$STATUS_B"
  cat "$WORK_DIR/a.log" "$WORK_DIR/b.log"
  exit 1
fi

if ! grep -q "overlapping reservation" "$LOSER_LOG"; then
  echo "The losing session failed, but not for the expected overlap protection."
  cat "$WORK_DIR/a.log" "$WORK_DIR/b.log"
  exit 1
fi

ASSIGNED_COUNT="$(psql "$DATABASE_URL" -At -v ON_ERROR_STOP=1 -c "select count(*) from public.reservations where id in ('$RES_A','$RES_B') and room_id='$ROOM_ID'")"
if [[ "$ASSIGNED_COUNT" != "1" ]]; then
  echo "Expected exactly one reservation assigned to the contested room; found $ASSIGNED_COUNT"
  exit 1
fi

echo "PASS: concurrent overlapping assignment serialized; winner=$WINNER; exactly one reservation owns the room."
