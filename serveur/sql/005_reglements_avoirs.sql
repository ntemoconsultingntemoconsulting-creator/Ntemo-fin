-- Règlement des avoirs « à rembourser » (émis sur une facture déjà payée) [FAC-05].
-- Deux façons, une seule fois par avoir et pour son montant entier :
-- - REMBOURSEMENT : NTÊMO a versé la somme à l'EMF (date et référence du virement) ;
-- - DEDUCTION : la somme est retirée de ce que l'EMF doit sur une autre facture à payer.
-- L'avoir reste figé : son règlement est une ligne à part, elle aussi en ajout seul.

CREATE TABLE reglements_avoirs (
  avoir_id     uuid PRIMARY KEY REFERENCES avoirs (id),
  mode         text NOT NULL CHECK (mode IN ('REMBOURSEMENT', 'DEDUCTION')),
  facture_id   uuid REFERENCES factures (id),
  montant_ttc  bigint NOT NULL CHECK (montant_ttc > 0),
  regle_le     date NOT NULL,
  reference    text,
  par          text NOT NULL,
  par_nom      text NOT NULL,
  cree_le      timestamptz NOT NULL DEFAULT now(),
  CHECK ((mode = 'DEDUCTION') = (facture_id IS NOT NULL)),
  CHECK (mode <> 'REMBOURSEMENT' OR (reference IS NOT NULL AND length(btrim(reference)) >= 3))
);
CREATE INDEX reglements_avoirs_facture ON reglements_avoirs (facture_id);

CREATE FUNCTION proteger_reglement_avoir() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  a record;
  f record;
  deja bigint;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'REGISTRE: le règlement d''un avoir ne se modifie ni ne se supprime' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO a FROM avoirs WHERE id = NEW.avoir_id;
  IF NOT a.a_rembourser THEN
    RAISE EXCEPTION 'REGISTRE: cet avoir n''est pas à rembourser (il a déjà réduit sa facture)' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.montant_ttc <> a.montant_ttc OR NEW.regle_le < a.date_emission THEN
    RAISE EXCEPTION 'REGISTRE: un avoir se règle en entier, au plus tôt le jour de son émission' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.mode = 'DEDUCTION' THEN
    -- Verrou de la facture : ni paiement, ni avoir, ni autre déduction en même temps.
    SELECT * INTO f FROM factures WHERE id = NEW.facture_id FOR UPDATE;
    IF f.emf_id <> a.emf_id OR f.statut <> 'EMISE' OR NEW.regle_le < f.date_emission THEN
      RAISE EXCEPTION 'REGISTRE: la déduction se fait sur une facture à payer du même EMF' USING ERRCODE = 'P0001';
    END IF;
    SELECT (SELECT coalesce(sum(montant_ttc), 0) FROM avoirs WHERE facture_id = f.id)
         + (SELECT coalesce(sum(montant_ttc), 0) FROM reglements_avoirs WHERE facture_id = f.id) INTO deja;
    IF deja + NEW.montant_ttc > f.montant_ttc THEN
      RAISE EXCEPTION 'REGISTRE: l''avoir dépasse le reste à payer de la facture' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER reglements_avoirs_protection BEFORE INSERT OR UPDATE OR DELETE ON reglements_avoirs
  FOR EACH ROW EXECUTE FUNCTION proteger_reglement_avoir();

-- Une facture à payer déjà réduite par une déduction ne peut pas recevoir un avoir supérieur à son reste :
-- la somme déduite serait perdue pour l'EMF. (Exécuté après avoirs_protection, qui verrouille la facture.)
CREATE FUNCTION verifier_avoir_apres_deduction() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  f record;
  deduit bigint;
  deja bigint;
BEGIN
  SELECT * INTO f FROM factures WHERE id = NEW.facture_id;
  SELECT coalesce(sum(montant_ttc), 0) INTO deduit FROM reglements_avoirs WHERE facture_id = f.id;
  IF f.statut = 'EMISE' AND deduit > 0 THEN
    SELECT coalesce(sum(montant_ttc), 0) INTO deja FROM avoirs WHERE facture_id = f.id;
    IF deja + deduit + NEW.montant_ttc > f.montant_ttc THEN
      RAISE EXCEPTION 'REGISTRE: l''avoir dépasse le reste à payer de la facture, déductions comprises' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER avoirs_reste_apres_deduction BEFORE INSERT ON avoirs
  FOR EACH ROW EXECUTE FUNCTION verifier_avoir_apres_deduction();
