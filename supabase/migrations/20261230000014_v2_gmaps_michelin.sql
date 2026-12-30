-- Thai77 v2: Add Google Maps Places API metadata, Michelin Guide tiers, and external ratings to public.places
-- Safe to run multiple times (IF NOT EXISTS).

alter table public.places
  add column if not exists google_place_id text,
  add column if not exists gmaps_primary_type text,
  add column if not exists michelin_tier text check (michelin_tier in ('star_2', 'star_1', 'bib_gourmand', 'selected')),
  add column if not exists price_level smallint check (price_level between 1 and 4),
  add column if not exists rating_external numeric(2,1) check (rating_external between 0 and 5),
  add column if not exists review_count_external integer check (review_count_external >= 0),
  add column if not exists tags text[] not null default '{}';

create unique index if not exists places_google_place_id_uidx
  on public.places (google_place_id)
  where google_place_id is not null;

create index if not exists places_michelin_tier_idx
  on public.places (michelin_tier)
  where michelin_tier is not null;

create index if not exists places_gmaps_primary_type_idx
  on public.places (gmaps_primary_type)
  where gmaps_primary_type is not null;
