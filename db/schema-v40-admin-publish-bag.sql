-- Relief.lu — migration v40 : publier un panier pour le compte d'un commerçant.
--
-- Certains commerçants (pas encore à l'aise avec l'app, ou en tout début de
-- partenariat) ont besoin que l'admin publie leurs premiers paniers à leur
-- place plutôt que d'attendre qu'ils s'y mettent eux-mêmes. Jusqu'ici, seule
-- la policy "verified merchants can insert their own bags" (schema-v14)
-- existait — strictement auth.uid() = merchant_id, aucune place pour un
-- tiers. Même mécanisme d'identification de l'admin que les policies
-- existantes ("admin can update any merchant", schema-v14 ; "admin can read
-- all reservations", schema-v16) : l'email du JWT, pas un rôle Postgres
-- dédié. On exige aussi que le commerçant ciblé soit vérifié, comme pour son
-- propre insert — pas de porte dérobée pour publier au nom d'un commerçant
-- non approuvé.

create policy "admin can insert bags for any merchant"
  on bags for insert
  to authenticated
  with check (
    auth.jwt() ->> 'email' = 'giovanni.ehp@gmail.com'
    and exists (select 1 from merchants m where m.id = bags.merchant_id and m.verified = true)
  );

-- Pour que l'admin puisse aussi gérer ensuite ce panier (annuler, changer le
-- prix tant qu'il est à quantité pleine, etc.) depuis MerchantBagRow.jsx —
-- même portée que la policy "merchants can update their own bags", mais pour
-- n'importe quel commerçant plutôt que seulement le sien.
create policy "admin can update any bag"
  on bags for update
  to authenticated
  using (auth.jwt() ->> 'email' = 'giovanni.ehp@gmail.com');

notify pgrst, 'reload schema';
