#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${SUPABASE_URL:-http://127.0.0.1:54321}"
FUNCTIONS_URL="${BASE_URL%/}/functions/v1"

assert_status() {
  local expected="$1"
  local label="$2"
  shift 2
  local response_file
  response_file="$(mktemp)"
  local actual
  actual="$(curl --silent --show-error --output "$response_file" --write-out '%{http_code}' "$@")"
  if [[ "$actual" != "$expected" ]]; then
    echo "FAIL: $label expected HTTP $expected, got HTTP $actual"
    cat "$response_file"
    rm -f "$response_file"
    exit 1
  fi
  echo "PASS: $label returned HTTP $actual"
  rm -f "$response_file"
}

# These requests deliberately contain no valid user token. The local function
# gateway is started with JWT verification disabled so the function-level
# auth.getUser checks are exercised directly. No Groq request should be made.
assert_status 401 "voice rejects missing JWT" \
  -X POST "$FUNCTIONS_URL/receptionist-voice" \
  -F "action=speak" -F "text=CI auth test"

assert_status 401 "voice rejects invalid JWT" \
  -X POST "$FUNCTIONS_URL/receptionist-voice" \
  -H "Authorization: Bearer not-a-real-jwt" \
  -F "action=speak" -F "text=CI auth test"

assert_status 401 "AI reply rejects missing JWT" \
  -X POST "$FUNCTIONS_URL/receptionist-ai-reply" \
  -H "Content-Type: application/json" \
  --data '{"organization_id":"32c43bc7-7fa2-4715-9072-ae93976cadcc","query":"hello"}'

assert_status 401 "AI reply rejects invalid JWT" \
  -X POST "$FUNCTIONS_URL/receptionist-ai-reply" \
  -H "Authorization: Bearer not-a-real-jwt" \
  -H "Content-Type: application/json" \
  --data '{"organization_id":"32c43bc7-7fa2-4715-9072-ae93976cadcc","query":"hello"}'

# Fake Paystack credentials are supplied by the CI-only env file. An invalid
# signature must be rejected before any call to Paystack or database writes.
assert_status 401 "Paystack webhook rejects invalid signature" \
  -X POST "$FUNCTIONS_URL/paystack-webhook" \
  -H "Content-Type: application/json" \
  -H "x-paystack-signature: invalid" \
  --data '{"event":"charge.success","data":{"reference":"VLR-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}}'

# Meta HMAC is checked against raw bytes before Supabase credentials or tenant data are read.\nassert_status 401 "WhatsApp webhook rejects invalid signature" \\\n  -X POST "$FUNCTIONS_URL/engine-whatsapp-webhook" \\\n  -H "Content-Type: application/json" \\\n  -H "X-Hub-Signature-256: sha256=0000000000000000000000000000000000000000000000000000000000000000" \\\n  --data '{"object":"whatsapp_business_account","entry":[]}'\n\necho "All local Edge Function HTTP security checks passed."
