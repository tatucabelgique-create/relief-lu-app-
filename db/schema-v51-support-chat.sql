-- Relief.lu — migration v51 : "Service client" (écran Profil, façon TGTG,
-- capture fournie le 2026-12-26) — remplace l'accordéon FAQ statique
-- (HelpFaqModal, conservé tel quel pour l'onglet "Aide" de BottomNav) par un
-- vrai historique de conversations avec un bot, alimenté par l'API Gemini
-- (Google, offre gratuite — voir supabase/functions/support-chat).
--
-- Écriture des messages réservée au service_role (l'Edge Function insère
-- le message du client ET la réponse du bot dans le même appel, après avoir
-- vérifié l'identité du client via son token) — jamais d'insertion directe
-- côté client, pour ne jamais laisser quelqu'un écrire un faux message
-- "assistant" dans son propre historique.

create table if not exists support_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table support_conversations enable row level security;

create policy "customers can read their own conversations"
  on support_conversations for select
  to authenticated
  using (auth.uid() = user_id);

grant select on public.support_conversations to authenticated;
grant select, insert, update, delete on public.support_conversations to service_role;

create table if not exists support_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references support_conversations(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  created_at timestamptz not null default now()
);
alter table support_messages enable row level security;

create policy "customers can read their own messages"
  on support_messages for select
  to authenticated
  using (exists (select 1 from support_conversations c where c.id = conversation_id and c.user_id = auth.uid()));

grant select on public.support_messages to authenticated;
grant select, insert, update, delete on public.support_messages to service_role;

notify pgrst, 'reload schema';
