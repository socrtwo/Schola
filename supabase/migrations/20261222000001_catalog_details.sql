-- Schola 2 on Supabase: an administrator can let a catalog editor also change
-- prices, dates and times, class sizes and offering numbers.
--
-- Off by default. It is the add-on role "catalog-details", which grants
-- catalog.details.edit (src/core/roles.ts; the generated role table is in the
-- next file) and counts only together with catalog.edit, the catalog editor.
-- The two lists below are CATALOG_OFFERING_FIELDS and CATALOG_DETAIL_FIELDS in
-- src/core/roles.ts; tests/supabase/schema.test.ts checks that they agree.
-- Presenter pay, other costs, status, venue, host, presenters, term and the
-- rest still need offerings.edit (the program chair).

create or replace function public.schola_guard_offerings()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  f text;
  texts boolean;
  details boolean;
begin
  if not public.schola_is_end_user() or public.schola_raw_write() or public.schola_has_permission('offerings.edit') then
    return new;
  end if;
  texts := public.schola_has_permission('catalog.edit');
  details := texts and public.schola_has_permission('catalog.details.edit');
  foreach f in array public.schola_changed_fields(to_jsonb(old), to_jsonb(new)) loop
    if texts and f in (
      'title', 'subtitle', 'description', 'catalog_blurb', 'image_url', 'image_attachment_id', 'image_credit',
      'catalog_order', 'featured'
    ) then
      continue;
    end if;
    if details and f in (
      'number', 'schedule', 'capacity', 'fee_cents', 'member_fee_cents', 'door_price_cents'
    ) then
      continue;
    end if;
    if details then
      raise exception 'Your account may change only the catalog text, pictures, number, dates and times, class size and prices of an offering (not %). Nothing was saved.', f
        using errcode = '42501';
    end if;
    raise exception 'Your account may change only the catalog text and pictures of an offering (not %). Nothing was saved.', f
      using errcode = '42501';
  end loop;
  return new;
end;
$$;
