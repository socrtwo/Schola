-- Schola 2 on Supabase: the picture and the colors of the website (January 2027).
--
--   * The large picture of the first page, for example the cover of the
--     catalog, may be a file the school keeps: visitors may open it, and
--     public_site() names it.
--   * public_site() says which colors the school chose for its website.
--   * Whoever looks after the website may keep its picture.
--
-- Functions only; no table changes. They keep the permissions they have.

create or replace function public.schola_can_edit_attachments()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.schola_has_permission('offerings.edit') or public.schola_has_permission('catalog.edit')
      or public.schola_has_permission('catalog.cover.edit') or public.schola_has_permission('presenters.edit')
      or public.schola_has_permission('publicity.edit') or public.schola_has_permission('site.edit')
      or public.schola_has_permission('settings.manage')
$$;

-- May anybody open the file with this name in the bucket "attachments"?
create or replace function public.schola_is_public_file(file_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.attachments a
    where a.blob_key = file_name and (
      exists (
        select 1 from public.offerings o
        left join public.terms t on t.id = o.term_id
        where o.status = 'published' and t.status is distinct from 'archived' and (
          o.image_attachment_id = a.id
          or exists (select 1 from public.presenters p
                     where p.photo_attachment_id = a.id and jsonb_typeof(o.presenter_ids) = 'array' and o.presenter_ids ? p.id::text)))
      or exists (select 1 from public.settings s where a.id::text in (s.org ->> 'logoAttachmentId', s.home ->> 'pictureAttachmentId'))
      or exists (select 1 from public.schola_public_catalogs() c where c.attachment_id = a.id::text)
    )
  )
$$;

-- The website's own pages, officers, rooms, recordings and classes called off.
create or replace function public.public_site()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'home', (
      select jsonb_build_object(
        'tagline', nullif(public.schola_js_trim(s.org ->> 'tagline'), ''),
        'termName', case when public.schola_js_truthy(h -> 'showTerm') then (select t.name from public.terms t where t.id = s.current_term_id) end,
        'news', (
          select coalesce(jsonb_agg(n -> 'text' order by case when jsonb_typeof(n -> 'order') = 'number' then (n ->> 'order')::numeric end nulls last, i), '[]'::jsonb)
          from jsonb_array_elements(case when jsonb_typeof(h -> 'news') = 'array' then h -> 'news' else '[]'::jsonb end) with ordinality as x(n, i)
          where public.schola_js_truthy(n -> 'published')
        ),
        'links', (
          select coalesce(jsonb_agg(jsonb_build_object('label', n -> 'label', 'url', n -> 'url')
            order by case when jsonb_typeof(n -> 'order') = 'number' then (n ->> 'order')::numeric end nulls last, i), '[]'::jsonb)
          from jsonb_array_elements(case when jsonb_typeof(h -> 'links') = 'array' then h -> 'links' else '[]'::jsonb end) with ordinality as x(n, i)
        ),
        'picture', case when f.blob_key is not null or public.schola_js_trim(h ->> 'pictureUrl') <> ''
          then jsonb_strip_nulls(jsonb_build_object('url', case when f.blob_key is null then public.schola_js_trim(h ->> 'pictureUrl') else '' end,
            'key', f.blob_key, 'alt', public.schola_js_trim(h ->> 'pictureAlt'))) end,
        'colors', nullif(h ->> 'colors', ''),
        'footer', nullif(public.schola_js_trim(h ->> 'footer'), ''),
        'donate', case when public.schola_js_truthy(h -> 'donate' -> 'published')
          then jsonb_build_object('label', h -> 'donate' -> 'label', 'body', h -> 'donate' -> 'body',
            'url', nullif(public.schola_js_trim(h -> 'donate' ->> 'url'), '')) end
      )
      from (select case when jsonb_typeof(s.home) = 'object' then s.home else '{}'::jsonb end as h) y
      left join public.attachments f on f.id::text = y.h ->> 'pictureAttachmentId'
    ),
    'pages', (
      select coalesce(jsonb_agg(jsonb_build_object('slug', p -> 'slug', 'title', p -> 'title', 'body', p -> 'body', 'inMenu', public.schola_js_truthy(p -> 'inMenu'))
        order by case when jsonb_typeof(p -> 'order') = 'number' then (p ->> 'order')::numeric end nulls last, i), '[]'::jsonb)
      from jsonb_array_elements(case when jsonb_typeof(s.site_pages) = 'array' then s.site_pages else '[]'::jsonb end) with ordinality as x(p, i)
      where public.schola_js_truthy(p -> 'published')
    ),
    'positions', (
      select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('title', p -> 'title', 'group', p -> 'group', 'duties', p -> 'duties',
          'holder', nullif(p ->> 'holder', ''), 'email', nullif(p ->> 'email', '')))
        order by case when jsonb_typeof(p -> 'order') = 'number' then (p ->> 'order')::numeric end nulls last, i), '[]'::jsonb)
      from jsonb_array_elements(case when jsonb_typeof(s.positions) = 'array' then s.positions else '[]'::jsonb end) with ordinality as x(p, i)
      where public.schola_js_truthy(p -> 'published')
    ),
    'venues', (
      select coalesce(jsonb_agg(jsonb_build_object('name', v.name, 'address', v.address)
          || jsonb_strip_nulls(jsonb_build_object('directions', v.directions, 'accessibilityNotes', v.notes)) order by v.name), '[]'::jsonb)
      from (
        select concat_ws(', ', nullif(x.name, ''), nullif(x.room, '')) as name,
          nullif(concat_ws(', ', nullif(btrim(x.street), ''), nullif(btrim(x.city), ''),
            nullif(btrim(concat_ws(' ', nullif(x.state, ''), nullif(x.zip, ''))), '')), '') as address,
          nullif(x.directions, '') as directions, nullif(x.accessibility_notes, '') as notes
        from public.venues x
        where x.active is true
      ) v
      where v.address is not null or v.directions is not null
    ),
    'videos', (
      select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'title', v.title, 'url', v.url,
            'recordedOn', to_char(v.recorded_on, 'YYYY-MM-DD'), 'termName', t.name)
          || jsonb_strip_nulls(jsonb_build_object('presenterName', nullif(v.presenter_name, ''), 'description', nullif(v.description, '')))
        order by v.recorded_on desc nulls last, v.title), '[]'::jsonb)
      from public.videos v
      left join public.terms t on t.id = v.term_id
      where v.published is true
    ),
    'calledOff', (
      select coalesce(jsonb_agg(jsonb_build_object('offeringId', o.id, 'number', o.number, 'title', o.title,
            'date', to_char(m.session_date, 'YYYY-MM-DD'), 'start', o.schedule -> 'start')
          || jsonb_strip_nulls(jsonb_build_object('reason', nullif(m.called_off_reason, '')))
        order by m.session_date, coalesce(o.schedule ->> 'start', ''), o.title), '[]'::jsonb)
      from public.sessions m
      join public.offerings o on o.id = m.offering_id and o.status = 'published'
      where m.held is false and to_char(m.session_date, 'YYYY-MM-DD') >= public.schola_today(s.timezone)
    ),
    'awards', case when public.schola_js_truthy(s.awards_program -> 'published') then s.awards_program end
  )
  from public.settings s
  where s.id = 'settings'
$$;

-- The version of these tables, which the app compares with what it needs.
create or replace function public.schola_status()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'installed', true,
    'schemaVersion', 7,
    'hasSettings', exists (select 1 from public.settings),
    'hasAdmin', exists (
      select 1 from public.app_users u
      where u.active is true and jsonb_typeof(u.roles) = 'array' and u.roles ? 'admin' and u.auth_user_id is not null)
  )
$$;
