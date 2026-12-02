-- Enforce tenant/property consistency across checkout and receipt records.
-- The existing properties table already has UNIQUE (organization_id, id).
alter table public.reservations
  add constraint reservations_org_id_property_uq unique (organization_id, id, property_id);

alter table public.folios
  add constraint folios_org_id_property_uq unique (organization_id, id, property_id),
  add constraint folios_property_scope_fk foreign key (organization_id, property_id)
    references public.properties (organization_id, id) on delete restrict,
  add constraint folios_stay_scope_fk foreign key (organization_id, stay_id, property_id)
    references public.reservations (organization_id, id, property_id) on delete restrict;

alter table public.folio_items
  add constraint folio_items_property_scope_fk foreign key (organization_id, property_id)
    references public.properties (organization_id, id) on delete restrict,
  add constraint folio_items_folio_scope_fk foreign key (organization_id, folio_id, property_id)
    references public.folios (organization_id, id, property_id) on delete cascade;

alter table public.payments
  add constraint payments_property_scope_fk foreign key (organization_id, property_id)
    references public.properties (organization_id, id) on delete restrict,
  add constraint payments_folio_scope_fk foreign key (organization_id, folio_id, property_id)
    references public.folios (organization_id, id, property_id) on delete restrict;

alter table public.receipts
  add constraint receipts_org_id_property_uq unique (organization_id, id, property_id),
  add constraint receipts_property_scope_fk foreign key (organization_id, property_id)
    references public.properties (organization_id, id) on delete restrict,
  add constraint receipts_stay_scope_fk foreign key (organization_id, stay_id, property_id)
    references public.reservations (organization_id, id, property_id) on delete restrict;

alter table public.receipt_links
  add constraint receipt_links_property_scope_fk foreign key (organization_id, property_id)
    references public.properties (organization_id, id) on delete restrict,
  add constraint receipt_links_receipt_scope_fk foreign key (organization_id, receipt_id, property_id)
    references public.receipts (organization_id, id, property_id) on delete restrict;

alter table public.receipt_deliveries
  add constraint receipt_deliveries_property_scope_fk foreign key (organization_id, property_id)
    references public.properties (organization_id, id) on delete restrict,
  add constraint receipt_deliveries_receipt_scope_fk foreign key (organization_id, receipt_id, property_id)
    references public.receipts (organization_id, id, property_id) on delete restrict;

alter table public.pass_tokens
  add constraint pass_tokens_property_scope_fk foreign key (organization_id, property_id)
    references public.properties (organization_id, id) on delete restrict,
  add constraint pass_tokens_stay_scope_fk foreign key (organization_id, stay_id, property_id)
    references public.reservations (organization_id, id, property_id) on delete restrict;

alter table public.checkout_manager_reviews
  add constraint checkout_manager_reviews_property_scope_fk foreign key (organization_id, property_id)
    references public.properties (organization_id, id) on delete restrict,
  add constraint checkout_manager_reviews_stay_scope_fk foreign key (organization_id, stay_id, property_id)
    references public.reservations (organization_id, id, property_id) on delete restrict;

alter table public.audit_log
  add constraint audit_log_property_scope_fk foreign key (organization_id, property_id)
    references public.properties (organization_id, id) on delete restrict;
