-- The door the research library is loaded through, shut.
--
-- Nothing the app can do writes to the library tables. A load is done by the database's
-- owner with scripts/load-library.mjs, which opens this door for one exact file (the
-- function is replaced by one that knows that file's SHA-256), sends the file, and shuts
-- the door again. Between loads the function is this stub, and nobody may call it.

create or replace function public.load_library(body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $load$
begin
  raise exception 'The library is not being loaded just now.';
end;
$load$;

revoke all on function public.load_library(text) from public, anon, authenticated;
