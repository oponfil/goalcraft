-- The person folded the funnel to a narrow strip on the board (its title's «), kept here so every
-- browser and computer shows it folded, as the funnels' order is.
alter table public.funnels add column if not exists folded boolean not null default false;
grant select (folded), update (folded) on public.funnels to authenticated;
