-- Avoirs (factures rectificatives) [FAC-05].
-- Une facture émise ne se modifie ni ne se supprime : on la corrige par un avoir, pièce numérotée
-- à part (AV-AAAA-NNNNN), elle aussi sans trou ni doublon, figée dès son émission.
-- - Avoir total sur une facture non payée : la facture passe à ANNULEE.
-- - Avoir partiel : il réduit ce que l'EMF doit payer.
-- - Avoir sur une facture déjà payée : NTÊMO doit la somme à l'EMF (a_rembourser).
-- Le total des avoirs d'une facture ne dépasse jamais son montant : c'est la base qui le garantit.

CREATE TABLE compteurs_avoirs (
  annee   integer PRIMARY KEY,
  dernier integer NOT NULL CHECK (dernier >= 0)
);

CREATE TABLE avoirs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  numero         text NOT NULL UNIQUE,
  annee          integer NOT NULL,
  rang           integer NOT NULL CHECK (rang > 0),
  facture_id     uuid NOT NULL REFERENCES factures (id),
  emf_id         text NOT NULL,
  date_emission  date NOT NULL,
  -- Avoir total : annule toute la facture (montants identiques aux siens).
  total          boolean NOT NULL,
  motif          text NOT NULL CHECK (length(btrim(motif)) >= 20),
  montant_ht     bigint NOT NULL CHECK (montant_ht > 0),
  taux_tva       numeric(6, 4) NOT NULL,
  montant_tva    bigint NOT NULL CHECK (montant_tva >= 0),
  montant_ttc    bigint NOT NULL CHECK (montant_ttc = montant_ht + montant_tva),
  a_rembourser   boolean NOT NULL,
  emetteur       jsonb NOT NULL,
  destinataire   jsonb NOT NULL,
  emis_par       text NOT NULL,
  emis_par_nom   text NOT NULL,
  emis_le        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (annee, rang)
);
CREATE INDEX avoirs_facture ON avoirs (facture_id);
CREATE INDEX avoirs_emf ON avoirs (emf_id, annee DESC, rang DESC);

CREATE FUNCTION proteger_avoir() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  f record;
  deja_ht bigint;
  deja_tva bigint;
  nb integer;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'REGISTRE: un avoir émis ne se modifie ni ne se supprime' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM compteurs_avoirs WHERE annee = NEW.annee AND dernier = NEW.rang) THEN
    RAISE EXCEPTION 'REGISTRE: numéro d''avoir hors séquence' USING ERRCODE = 'P0001';
  END IF;
  -- Verrou de la facture : deux avoirs simultanés ne peuvent pas dépasser ensemble son montant.
  SELECT * INTO f FROM factures WHERE id = NEW.facture_id FOR UPDATE;
  IF NEW.emf_id <> f.emf_id OR NEW.taux_tva <> f.taux_tva THEN
    RAISE EXCEPTION 'REGISTRE: un avoir reprend l''EMF et le taux de TVA de sa facture' USING ERRCODE = 'P0001';
  END IF;
  SELECT coalesce(sum(montant_ht), 0), coalesce(sum(montant_tva), 0), count(*) INTO deja_ht, deja_tva, nb FROM avoirs WHERE facture_id = f.id;
  IF f.statut = 'ANNULEE' AND (nb > 0 OR NOT NEW.total) THEN
    -- Une facture annulée avant l'existence des avoirs peut recevoir un seul avoir total de régularisation.
    RAISE EXCEPTION 'REGISTRE: facture annulée : seul un avoir total de régularisation est possible, une fois' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.a_rembourser <> (f.statut = 'PAYEE') THEN
    RAISE EXCEPTION 'REGISTRE: un avoir n''est à rembourser que sur une facture payée' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.total AND (nb > 0 OR NEW.montant_ht <> f.montant_ht OR NEW.montant_tva <> f.montant_tva) THEN
    RAISE EXCEPTION 'REGISTRE: un avoir total reprend exactement la facture, sans autre avoir' USING ERRCODE = 'P0001';
  END IF;
  IF deja_ht + NEW.montant_ht > f.montant_ht OR deja_tva + NEW.montant_tva > f.montant_tva THEN
    RAISE EXCEPTION 'REGISTRE: le total des avoirs dépasserait le montant de la facture' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER avoirs_protection BEFORE INSERT OR UPDATE OR DELETE ON avoirs
  FOR EACH ROW EXECUTE FUNCTION proteger_avoir();

CREATE FUNCTION proteger_compteur_avoirs() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND NEW.dernier <> OLD.dernier + 1) OR (TG_OP = 'INSERT' AND NEW.dernier <> 1) THEN
    RAISE EXCEPTION 'REGISTRE: le compteur d''avoirs avance d''un en un' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER compteurs_avoirs_protection BEFORE INSERT OR UPDATE OR DELETE ON compteurs_avoirs
  FOR EACH ROW EXECUTE FUNCTION proteger_compteur_avoirs();

CREATE FUNCTION verifier_compteur_avoirs() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM avoirs WHERE annee = NEW.annee AND rang = NEW.dernier) THEN
    RAISE EXCEPTION 'REGISTRE: numéro d''avoir % de l''année % réservé sans avoir (trou dans la numérotation)', NEW.dernier, NEW.annee
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER compteurs_avoirs_sans_trou AFTER INSERT OR UPDATE ON compteurs_avoirs
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verifier_compteur_avoirs();
