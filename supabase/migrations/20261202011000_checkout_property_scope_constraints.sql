-- Idempotent tenant/property scope constraints for checkout data.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reservations_org_id_property_uq' AND conrelid = 'public.reservations'::regclass) THEN
    alter table public.reservations add constraint reservations_org_id_property_uq unique (organization_id, id, property_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'folios_org_id_property_uq' AND conrelid = 'public.folios'::regclass) THEN
    alter table public.folios add constraint folios_org_id_property_uq unique (organization_id, id, property_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'folios_property_scope_fk' AND conrelid = 'public.folios'::regclass) THEN
    alter table public.folios add constraint folios_property_scope_fk foreign key (organization_id, property_id) references public.properties (organization_id, id) on delete restrict;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'folios_stay_scope_fk' AND conrelid = 'public.folios'::regclass) THEN
    alter table public.folios add constraint folios_stay_scope_fk foreign key (organization_id, stay_id, property_id) references public.reservations (organization_id, id, property_id) on delete restrict;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'folio_items_property_scope_fk' AND conrelid = 'public.folio_items'::regclass) THEN
    alter table public.folio_items add constraint folio_items_property_scope_fk foreign key (organization_id, property_id) references public.properties (organization_id, id) on delete restrict;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'folio_items_folio_scope_fk' AND conrelid = 'public.folio_items'::regclass) THEN
    alter table public.folio_items add constraint folio_items_folio_scope_fk foreign key (organization_id, folio_id, property_id) references public.folios (organization_id, id, property_id) on delete cascade;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payments_property_scope_fk' AND conrelid = 'public.payments'::regclass) THEN
    alter table public.payments add constraint payments_property_scope_fk foreign key (organization_id, property_id) references public.properties (organization_id, id) on delete restrict;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payments_folio_scope_fk' AND conrelid = 'public.payments'::regclass) THEN
    alter table public.payments add constraint payments_folio_scope_fk foreign key (organization_id, folio_id, property_id) references public.folios (organization_id, id, property_id) on delete restrict;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'receipts_org_id_property_uq' AND conrelid = 'public.receipts'::regclass) THEN
    alter table public.receipts add constraint receipts_org_id_property_uq unique (organization_id, id, property_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'receipts_property_scope_fk' AND conrelid = 'public.receipts'::regclass) THEN
    alter table public.receipts add constraint receipts_property_scope_fk foreign key (organization_id, property_id) references public.properties (organization_id, id) on delete restrict;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'receipts_stay_scope_fk' AND conrelid = 'public.receipts'::regclass) THEN
    alter table public.receipts add constraint receipts_stay_scope_fk foreign key (organization_id, stay_id, property_id) references public.reservations (organization_id, id, property_id) on delete restrict;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'receipt_links_property_scope_fk' AND conrelid = 'public.receipt_links'::regclass) THEN
    alter table public.receipt_links add constraint receipt_links_property_scope_fk foreign key (organization_id, property_id) references public.properties (organization_id, id) on delete restrict;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'receipt_links_receipt_scope_fk' AND conrelid = 'public.receipt_links'::regclass) THEN
    alter table public.receipt_links add constraint receipt_links_receipt_scope_fk foreign key (organization_id, receipt_id, property_id) references public.receipts (organization_id, id, property_id) on delete restrict;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'receipt_deliveries_property_scope_fk' AND conrelid = 'public.receipt_deliveries'::regclass) THEN
    alter table public.receipt_deliveries add constraint receipt_deliveries_property_scope_fk foreign key (organization_id, property_id) references public.properties (organization_id, id) on delete restrict;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'receipt_deliveries_receipt_scope_fk' AND conrelid = 'public.receipt_deliveries'::regclass) THEN
    alter table public.receipt_deliveries add constraint receipt_deliveries_receipt_scope_fk foreign key (organization_id, receipt_id, property_id) references public.receipts (organization_id, id, property_id) on delete restrict;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pass_tokens_property_scope_fk' AND conrelid = 'public.pass_tokens'::regclass) THEN
    alter table public.pass_tokens add constraint pass_tokens_property_scope_fk foreign key (organization_id, property_id) references public.properties (organization_id, id) on delete restrict;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pass_tokens_stay_scope_fk' AND conrelid = 'public.pass_tokens'::regclass) THEN
    alter table public.pass_tokens add constraint pass_tokens_stay_scope_fk foreign key (organization_id, stay_id, property_id) references public.reservations (organization_id, id, property_id) on delete restrict;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'checkout_manager_reviews_property_scope_fk' AND conrelid = 'public.checkout_manager_reviews'::regclass) THEN
    alter table public.checkout_manager_reviews add constraint checkout_manager_reviews_property_scope_fk foreign key (organization_id, property_id) references public.properties (organization_id, id) on delete restrict;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'checkout_manager_reviews_stay_scope_fk' AND conrelid = 'public.checkout_manager_reviews'::regclass) THEN
    alter table public.checkout_manager_reviews add constraint checkout_manager_reviews_stay_scope_fk foreign key (organization_id, stay_id, property_id) references public.reservations (organization_id, id, property_id) on delete restrict;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'audit_log_property_scope_fk' AND conrelid = 'public.audit_log'::regclass) THEN
    alter table public.audit_log add constraint audit_log_property_scope_fk foreign key (organization_id, property_id) references public.properties (organization_id, id) on delete restrict;
  END IF;
END $$;
