-- Keep at most one unresolved manager review per stay.
create unique index if not exists checkout_manager_reviews_one_pending_per_stay_idx
  on public.checkout_manager_reviews (stay_id)
  where status = 'pending';
