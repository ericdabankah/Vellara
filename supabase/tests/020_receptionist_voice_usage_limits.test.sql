begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

select is(
  private.consume_receptionist_voice_quota('91000000-0000-4000-8000-000000000001','transcribe')->>'allowed',
  'true',
  'first transcription request is allowed'
);
select is(
  private.consume_receptionist_voice_quota('91000000-0000-4000-8000-000000000001','transcribe')->>'allowed',
  'true',
  'second transcription request is allowed'
);
select is(
  private.consume_receptionist_voice_quota('91000000-0000-4000-8000-000000000001','transcribe')->>'allowed',
  'true',
  'third transcription request is allowed'
);
select is(
  private.consume_receptionist_voice_quota('91000000-0000-4000-8000-000000000001','transcribe')->>'allowed',
  'true',
  'fourth transcription request is allowed'
);
select is(
  private.consume_receptionist_voice_quota('91000000-0000-4000-8000-000000000001','transcribe')->>'allowed',
  'true',
  'fifth transcription request is allowed'
);
select is(
  private.consume_receptionist_voice_quota('91000000-0000-4000-8000-000000000001','transcribe')->>'allowed',
  'false',
  'sixth transcription request in the same minute is rejected'
);
select is(
  private.consume_receptionist_voice_quota('91000000-0000-4000-8000-000000000002','speak')->>'allowed',
  'true',
  'speech quota is independent from another user and action'
);
select ok(
  private.complete_receptionist_voice_usage(
    (select id from private.receptionist_voice_usage_events
      where user_id = '91000000-0000-4000-8000-000000000002'
        and action = 'speak' and outcome = 'allowed'
      order by created_at desc limit 1),
    'success',
    'test_success'
  ),
  'service-side completion records successful outcome'
);
select ok(
  not has_function_privilege('authenticated','private.consume_receptionist_voice_quota(uuid,text)','EXECUTE')
  and not has_function_privilege('anon','private.consume_receptionist_voice_quota(uuid,text)','EXECUTE')
  and has_function_privilege('service_role','private.consume_receptionist_voice_quota(uuid,text)','EXECUTE'),
  'quota RPC is executable only by service_role'
);

select * from finish();
rollback;
