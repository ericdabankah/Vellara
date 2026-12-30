begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

select is(
  public.consume_receptionist_voice_quota('91000000-0000-4000-8000-000000000001','transcribe')->>'allowed',
  'true',
  'first transcription request is allowed'
);
select is(
  public.consume_receptionist_voice_quota('91000000-0000-4000-8000-000000000001','transcribe')->>'allowed',
  'true',
  'second transcription request is allowed'
);
select is(
  public.consume_receptionist_voice_quota('91000000-0000-4000-8000-000000000001','transcribe')->>'allowed',
  'true',
  'third transcription request is allowed'
);
select is(
  public.consume_receptionist_voice_quota('91000000-0000-4000-8000-000000000001','transcribe')->>'allowed',
  'true',
  'fourth transcription request is allowed'
);
select is(
  public.consume_receptionist_voice_quota('91000000-0000-4000-8000-000000000001','transcribe')->>'allowed',
  'true',
  'fifth transcription request is allowed'
);
select is(
  public.consume_receptionist_voice_quota('91000000-0000-4000-8000-000000000001','transcribe')->>'allowed',
  'false',
  'sixth transcription request in the same minute is rejected'
);
select is(
  public.consume_receptionist_voice_quota('91000000-0000-4000-8000-000000000002','speak')->>'allowed',
  'true',
  'speech quota is independent from another user and action'
);
select ok(
  public.complete_receptionist_voice_usage(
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
  not has_function_privilege('authenticated','public.consume_receptionist_voice_quota(uuid,text)','EXECUTE')
  and not has_function_privilege('anon','public.consume_receptionist_voice_quota(uuid,text)','EXECUTE')
  and has_function_privilege('service_role','public.consume_receptionist_voice_quota(uuid,text)','EXECUTE'),
  'quota RPC is executable only by service_role'
);


select lives_ok(
  $test$ do $body$
  declare
    i integer;
    v_result jsonb;
  begin
    for i in 1..10 loop
      v_result := public.consume_receptionist_voice_quota('91000000-0000-4000-8000-000000000003','speak');
      if v_result->>'allowed' <> 'true' then
        raise exception 'speech request % was unexpectedly denied', i;
      end if;
    end loop;
  end;
  $body$ language plpgsql $test$,
  'first ten speech requests are allowed in the minute window'
);
select is(
  public.consume_receptionist_voice_quota('91000000-0000-4000-8000-000000000003','speak')->>'allowed',
  'false',
  'eleventh speech request in the same minute is rejected'
);

insert into private.receptionist_voice_quota_buckets
  (user_id, action, window_kind, window_start, request_count)
values
  ('91000000-0000-4000-8000-000000000004','transcribe','day',
   date_trunc('day', now() at time zone 'UTC') at time zone 'UTC',100),
  ('91000000-0000-4000-8000-000000000005','speak','day',
   date_trunc('day', now() at time zone 'UTC') at time zone 'UTC',200);

select is(
  public.consume_receptionist_voice_quota('91000000-0000-4000-8000-000000000004','transcribe')->>'allowed',
  'false',
  'daily transcription cap is enforced'
);
select is(
  public.consume_receptionist_voice_quota('91000000-0000-4000-8000-000000000005','speak')->>'allowed',
  'false',
  'daily speech generation cap is enforced'
);

select * from finish();
rollback;
