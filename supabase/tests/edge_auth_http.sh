#!/usr/bin/env bash
set -euo pipefail

FUNCTIONS_URL="http://127.0.0.1:54321/functions/v1"

assert_status() {
  local expected="$1" label="$2"
  shift 2
  local response_file actual
  response_file="$(mktemp)"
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

# Set EDGE_TEST_MODE=whatsapp to isolate the Meta webhook worker during diagnosis.
if [[ "${EDGE_TEST_MODE:-all}" != "whatsapp" ]]; then
  # Function-level JWT checks run behind the local gateway with gateway JWT verification disabled.
  assert_status 401 "voice rejects missing JWT" -X POST "$FUNCTIONS_URL/receptionist-voice" -F "action=speak" -F "text=CI auth test"
  assert_status 401 "voice rejects invalid JWT" -X POST "$FUNCTIONS_URL/receptionist-voice" -H "Authorization: Bearer not-a-real-jwt" -F "action=speak" -F "text=CI auth test"
  assert_status 401 "AI reply rejects missing JWT" -X POST "$FUNCTIONS_URL/receptionist-ai-reply" -H "Content-Type: application/json" --data '{"organization_id":"32c43bc7-7fa2-4715-9072-ae93976cadcc","query":"hello"}'
  assert_status 401 "AI reply rejects invalid JWT" -X POST "$FUNCTIONS_URL/receptionist-ai-reply" -H "Authorization: Bearer not-a-real-jwt" -H "Content-Type: application/json" --data '{"organization_id":"32c43bc7-7fa2-4715-9072-ae93976cadcc","query":"hello"}'
  assert_status 401 "knowledge context rejects missing JWT" -X POST "$FUNCTIONS_URL/receptionist-knowledge-context" -H "Content-Type: application/json" --data '{"organization_id":"32c43bc7-7fa2-4715-9072-ae93976cadcc","query":"hotel policies"}'
  assert_status 401 "knowledge context rejects invalid JWT" -X POST "$FUNCTIONS_URL/receptionist-knowledge-context" -H "Authorization: Bearer not-a-real-jwt" -H "Content-Type: application/json" --data '{"organization_id":"32c43bc7-7fa2-4715-9072-ae93976cadcc","query":"hotel policies"}'

  # Invalid provider signatures must be rejected before external calls or tenant writes.
  assert_status 401 "Paystack webhook rejects invalid signature" -X POST "$FUNCTIONS_URL/paystack-webhook" -H "Content-Type: application/json" -H "x-paystack-signature: invalid" --data '{"event":"charge.success","data":{"reference":"VLR-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}}'
fi

if [[ "${EDGE_TEST_MODE:-all}" == "all" || "${EDGE_TEST_MODE:-all}" == "whatsapp" ]]; then
  assert_status 401 "WhatsApp webhook rejects invalid signature" -X POST "$FUNCTIONS_URL/engine-whatsapp-webhook" -H "Content-Type: application/json" -H "X-Hub-Signature-256: sha256=0000000000000000000000000000000000000000000000000000000000000000" --data '{"object":"whatsapp_business_account","entry":[]}'
fi

echo "Local Edge Function HTTP security checks passed for mode: ${EDGE_TEST_MODE:-all}."
