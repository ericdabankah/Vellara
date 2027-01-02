#!/usr/bin/env bash
set -euo pipefail

FUNCTIONS_URL="http://127.0.0.1:54321/functions/v1"
PROPERTY_A="42000000-0000-4000-8000-000000000001"
PROPERTY_B="42000000-0000-4000-8000-000000000002"
PROPERTY_INACTIVE="42000000-0000-4000-8000-000000000003"
ORG_ID="32000000-0000-4000-8000-000000000001"
ROOM_TYPE_A="52000000-0000-4000-8000-000000000001"
KNOWLEDGE_A="62000000-0000-4000-8000-000000000001"
EMAIL="phase-one-edge-manager@example.invalid"
PASSWORD="$(openssl rand -hex 24)"
VERIFIER_EMAIL="phase-one-edge-verifier@example.invalid"
VERIFIER_PASSWORD="$(openssl rand -hex 24)"

# Read only the disposable local stack credentials. Never print them.
eval "$(supabase status -o env)"
: "${API_URL:?Supabase API_URL is missing}"
: "${ANON_KEY:?Supabase ANON_KEY is missing}"
: "${SERVICE_ROLE_KEY:?Supabase SERVICE_ROLE_KEY is missing}"
: "${DB_URL:?Supabase DB_URL is missing}"

user_response="$(curl --silent --show-error --fail \
  -X POST "$API_URL/auth/v1/admin/users" \
  -H "apikey: $SERVICE_ROLE_KEY" \
  -H "Authorization: Bearer $SERVICE_ROLE_KEY" \
  -H "Content-Type: application/json" \
  --data "$(jq -nc --arg email "$EMAIL" --arg password "$PASSWORD" '{email:$email,password:$password,email_confirm:true}')")"
USER_ID="$(jq -r '.id // empty' <<<"$user_response")"
if [[ -z "$USER_ID" ]]; then
  echo "FAIL: could not create local authenticated test user."
  exit 1
fi

verifier_response="$(curl --silent --show-error --fail \
  -X POST "$API_URL/auth/v1/admin/users" \
  -H "apikey: $SERVICE_ROLE_KEY" \
  -H "Authorization: Bearer $SERVICE_ROLE_KEY" \
  -H "Content-Type: application/json" \
  --data "$(jq -nc --arg email "$VERIFIER_EMAIL" --arg password "$VERIFIER_PASSWORD" '{email:$email,password:$password,email_confirm:true}')")"
VERIFIER_ID="$(jq -r '.id // empty' <<<"$verifier_response")"
if [[ -z "$VERIFIER_ID" ]]; then
  echo "FAIL: could not create local verification-role test user."
  exit 1
fi

# Fixture writes happen only against the disposable local database.
psql "$DB_URL" -v ON_ERROR_STOP=1 -v user_id="$USER_ID" -v verifier_id="$VERIFIER_ID" <<'SQL'
insert into public.organizations (id,name,status)
values ('32000000-0000-4000-8000-000000000001','Phase One Edge Scope Test','active');

insert into public.organization_memberships (organization_id,user_id,role,status)
values
 ('32000000-0000-4000-8000-000000000001', :'user_id'::uuid,'manager','active'),
 ('32000000-0000-4000-8000-000000000001', :'verifier_id'::uuid,'verification','active');

insert into public.business_profiles (organization_id,business_type,display_name)
values ('32000000-0000-4000-8000-000000000001','hotel','Phase One Edge Test Hotel');

insert into public.organization_modules (organization_id,module_key,is_enabled)
values ('32000000-0000-4000-8000-000000000001','hospitality',true);

insert into public.properties (id,organization_id,vertical,name,slug,created_by)
values
 ('42000000-0000-4000-8000-000000000001','32000000-0000-4000-8000-000000000001','hospitality','Assigned Property','phase-one-edge-assigned',null),
 ('42000000-0000-4000-8000-000000000002','32000000-0000-4000-8000-000000000001','hospitality','Unassigned Property','phase-one-edge-unassigned',null);

insert into public.properties (id,organization_id,vertical,name,slug,status,created_by)
values ('42000000-0000-4000-8000-000000000003','32000000-0000-4000-8000-000000000001','hospitality','Inactive Property','phase-one-edge-inactive','inactive',null);

insert into public.property_staff_assignments (organization_id,property_id,user_id,granted_by)
values ('32000000-0000-4000-8000-000000000001','42000000-0000-4000-8000-000000000001', :'user_id'::uuid, :'user_id'::uuid),
 ('32000000-0000-4000-8000-000000000001','42000000-0000-4000-8000-000000000003', :'user_id'::uuid, :'user_id'::uuid);

insert into public.room_types (id,organization_id,property_id,name,description,default_capacity)
values
 ('52000000-0000-4000-8000-000000000001','32000000-0000-4000-8000-000000000001','42000000-0000-4000-8000-000000000001','Assigned Standard','Assigned property room type',2),
 ('52000000-0000-4000-8000-000000000002','32000000-0000-4000-8000-000000000001','42000000-0000-4000-8000-000000000002','Unassigned Standard','Must not be visible',2);

insert into public.receptionist_knowledge_entries (id,organization_id,property_id,category,title,body,is_active,created_by)
values
 ('62000000-0000-4000-8000-000000000001','32000000-0000-4000-8000-000000000001',null,'faq','Workspace check-in policy','Shared check-in test policy.',true,:'user_id'::uuid),
 ('62000000-0000-4000-8000-000000000002','32000000-0000-4000-8000-000000000001','42000000-0000-4000-8000-000000000001','faq','Assigned property check-in','Assigned property check-in test policy.',true,:'user_id'::uuid),
 ('62000000-0000-4000-8000-000000000003','32000000-0000-4000-8000-000000000001','42000000-0000-4000-8000-000000000002','faq','Unassigned property check-in','Secret unassigned property policy.',true,:'user_id'::uuid);
SQL

auth_response="$(curl --silent --show-error --fail \
  -X POST "$API_URL/auth/v1/token?grant_type=password" \
  -H "apikey: $ANON_KEY" \
  -H "Content-Type: application/json" \
  --data "$(jq -nc --arg email "$EMAIL" --arg password "$PASSWORD" '{email:$email,password:$password}')")"
ACCESS_TOKEN="$(jq -r '.access_token // empty' <<<"$auth_response")"
if [[ -z "$ACCESS_TOKEN" ]]; then
  echo "FAIL: could not obtain a valid local JWT for the integration test."
  exit 1
fi

response_file="$(mktemp)"
cleanup() { rm -f "$response_file"; }
trap cleanup EXIT

request_context() {
  local property_id="$1" expected_status="$2" label="$3" org_id="${4:-$ORG_ID}"
  local body status
  body="$(jq -nc --arg org "$org_id" --arg property "$property_id" '{organization_id:$org,property_id:(if $property == "" then null else $property end),query:"check-in",limit:6}')"
  status="$(curl --silent --show-error --output "$response_file" --write-out '%{http_code}' \
    -X POST "$FUNCTIONS_URL/receptionist-knowledge-context" \
    -H "Authorization: Bearer $ACCESS_TOKEN" \
    -H "Content-Type: application/json" \
    --data "$body")"
  if [[ "$status" != "$expected_status" ]]; then
    echo "FAIL: $label expected HTTP $expected_status, got $status"
    cat "$response_file"
    exit 1
  fi
  echo "PASS: $label returned HTTP $status"
}

request_context "$PROPERTY_A" "200" "assigned property context"
jq -e --arg property "$PROPERTY_A" \
  '.property_id == $property and
   ([.structured_sources[] | select(.field_key == "name" and .value == "Assigned Property")] | length == 1) and
   ([.structured_sources[] | select(.source_kind == "room_type" and .field_key == "name" and .value == "Assigned Standard")] | length == 1) and
   ([.entries[] | select(.title == "Assigned property check-in")] | length == 1) and
   ([.entries[] | select(.title == "Unassigned property check-in")] | length == 0) and
   (.context | contains("Unassigned Property") | not)' "$response_file" >/dev/null
echo "PASS: Property A response contains only assigned property facts and knowledge."

request_context "$PROPERTY_B" "404" "unassigned property is denied"
request_context "$PROPERTY_INACTIVE" "404" "inactive property is denied"
request_context "" "403" "foreign tenant workspace is denied" "32000000-0000-4000-8000-000000000099"
request_context "" "200" "organization-only context"
jq -e '.property_id == null and
  ([.structured_sources[] | select(.source_kind == "property" or .source_kind == "room_type")] | length == 0) and
  ([.entries[] | select(.property_id != null)] | length == 0)' "$response_file" >/dev/null
echo "PASS: organization-only response excludes all property-scoped data."

request_raw() {
  local body="$1" expected_status="$2" label="$3"
  local status
  status="$(curl --silent --show-error --output "$response_file" --write-out '%{http_code}' \
    -X POST "$FUNCTIONS_URL/receptionist-knowledge-context" \
    -H "Authorization: Bearer $ACCESS_TOKEN" \
    -H "Content-Type: application/json" \
    --data "$body")"
  if [[ "$status" != "$expected_status" ]]; then
    echo "FAIL: $label expected HTTP $expected_status, got $status"
    cat "$response_file"
    exit 1
  fi
  echo "PASS: $label returned HTTP $status"
}

request_raw '{"organization_id":"not-a-uuid","query":"check-in"}' "400" "malformed organization UUID"
request_raw "$(jq -nc --arg org "$ORG_ID" '{organization_id:$org,property_id:"not-a-uuid",query:"check-in"}')" "400" "malformed property UUID"
request_raw "$(jq -nc --arg org "$ORG_ID" '{organization_id:$org,query:"x"}')" "400" "query below minimum length"
request_raw "$(jq -nc --arg org "$ORG_ID" '{organization_id:$org}')" "400" "missing query"

verifier_auth="$(curl --silent --show-error --fail \
  -X POST "$API_URL/auth/v1/token?grant_type=password" \
  -H "apikey: $ANON_KEY" \
  -H "Content-Type: application/json" \
  --data "$(jq -nc --arg email "$VERIFIER_EMAIL" --arg password "$VERIFIER_PASSWORD" '{email:$email,password:$password}')")"
VERIFIER_TOKEN="$(jq -r '.access_token // empty' <<<"$verifier_auth")"
if [[ -z "$VERIFIER_TOKEN" ]]; then
  echo "FAIL: could not obtain verification-role test JWT."
  exit 1
fi

ai_status="$(curl --silent --show-error --output "$response_file" --write-out '%{http_code}' \
  -X POST "$FUNCTIONS_URL/receptionist-ai-reply" \
  -H "Authorization: Bearer $VERIFIER_TOKEN" \
  -H "Content-Type: application/json" \
  --data "$(jq -nc --arg org "$ORG_ID" '{organization_id:$org,query:"Check the hotel policy"}')")"
if [[ "$ai_status" != "403" ]]; then
  echo "FAIL: verification role expected Owner Desk AI HTTP 403, got $ai_status"
  cat "$response_file"
  exit 1
fi
echo "PASS: verification role is denied private Owner Desk AI access (HTTP 403)."

echo "Authenticated Phase One knowledge scope, malformed payload and AI role checks passed."
