create table words (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  word text not null,
  pos text, meaning text, short text,
  examples jsonb not null default '[]',
  correct int not null default 0,
  wrong int not null default 0,
  created_at timestamptz not null default now()
);
create unique index words_user_word on words (user_id, lower(word));
alter table words enable row level security;
create policy "own words" on words for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
