-- =====================================================================================
-- NTÊMO Fin : commissions, relevés mensuels et factures aux EMF [FAC-03..06, EMF-13]
--
-- Chaque mois, NTÊMO établit pour chaque EMF un relevé : sa part des commissions réellement
-- prélevées (tours de tontine, retraits de collecte, inscrites dans le registre) et la licence
-- prévue par la convention. L'EMF valide ou conteste ; la validation émet la facture.
-- Garanties imposées PAR LA BASE :
--   1. Une opération n'est facturée que dans un seul relevé (non annulé).
--   2. Numérotation des factures continue, sans trou ni doublon, par année.
--   3. Une facture émise est figée : seuls son paiement ou son annulation sont enregistrés.
--   4. Le contenu d'un relevé ne change plus une fois envoyé à l'EMF.
-- =====================================================================================
SET search_path = registre;

CREATE TABLE releves_commissions (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  emf_id                text NOT NULL,
  periode               char(7) NOT NULL CHECK (periode ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  statut                text NOT NULL DEFAULT 'BROUILLON' CHECK (statut IN ('BROUILLON', 'ENVOYE', 'VALIDE', 'CONTESTE', 'ANNULE')),
  -- Conditions de la convention appliquées (photographie au moment de l'établissement).
  convention_reference  text NOT NULL,
  part_ntemo_pct        numeric(5, 2) NOT NULL CHECK (part_ntemo_pct BETWEEN 0 AND 100),
  total_commissions     bigint NOT NULL CHECK (total_commissions >= 0),
  part_ntemo            bigint NOT NULL CHECK (part_ntemo >= 0),
  montant_ht            bigint NOT NULL CHECK (montant_ht >= 0),
  etabli_par            text NOT NULL,
  etabli_par_nom        text NOT NULL,
  etabli_le             timestamptz NOT NULL DEFAULT now(),
  envoye_le             timestamptz,
  decide_par            text,
  decide_par_nom        text,
  decide_le             timestamptz,
  motif_contestation    text CHECK (motif_contestation IS NULL OR length(btrim(motif_contestation)) >= 20),
  motif_annulation      text,
  -- Un relevé contesté a un motif ; ce motif reste dans l'historique si le relevé est ensuite annulé.
  CHECK (statut <> 'CONTESTE' OR motif_contestation IS NOT NULL),
  CHECK (statut <> 'ANNULE' OR motif_annulation IS NOT NULL)
);
-- Un seul relevé en cours ou validé par EMF et par mois.
CREATE UNIQUE INDEX releves_uniques ON releves_commissions (emf_id, periode) WHERE statut <> 'ANNULE';

CREATE TABLE lignes_releve_commissions (
  releve_id          uuid NOT NULL REFERENCES releves_commissions (id),
  rang               smallint NOT NULL,
  libelle            text NOT NULL,
  quantite           integer NOT NULL CHECK (quantite >= 0),
  prix_unitaire_ht   bigint NOT NULL CHECK (prix_unitaire_ht >= 0),
  montant_ht         bigint NOT NULL CHECK (montant_ht >= 0),
  detail             text,
  PRIMARY KEY (releve_id, rang)
);

-- Commission de chaque opération incluse dans un relevé (traçabilité opération ↔ facture).
CREATE TABLE commissions (
  operation_id   uuid PRIMARY KEY REFERENCES operations (id),
  releve_id      uuid NOT NULL REFERENCES releves_commissions (id),
  type           text NOT NULL CHECK (type IN ('TOUR_TONTINE', 'RETRAIT_COLLECTE')),
  montant_base   bigint NOT NULL CHECK (montant_base > 0),
  commission     bigint NOT NULL CHECK (commission >= 0),
  part_ntemo     bigint NOT NULL CHECK (part_ntemo >= 0 AND part_ntemo <= commission)
);
CREATE INDEX commissions_releve ON commissions (releve_id);

CREATE TABLE compteurs_factures (
  annee   integer PRIMARY KEY,
  dernier integer NOT NULL CHECK (dernier >= 0)
);

CREATE TABLE factures (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  numero              text NOT NULL UNIQUE,
  annee               integer NOT NULL,
  rang                integer NOT NULL CHECK (rang > 0),
  emf_id              text NOT NULL,
  releve_id           uuid NOT NULL UNIQUE REFERENCES releves_commissions (id),
  periode             char(7) NOT NULL,
  date_emission       date NOT NULL,
  date_echeance       date NOT NULL CHECK (date_echeance >= date_emission),
  montant_ht          bigint NOT NULL CHECK (montant_ht >= 0),
  taux_tva            numeric(6, 4) NOT NULL CHECK (taux_tva >= 0 AND taux_tva < 1),
  montant_tva         bigint NOT NULL CHECK (montant_tva >= 0),
  montant_ttc         bigint NOT NULL CHECK (montant_ttc = montant_ht + montant_tva),
  emetteur            jsonb NOT NULL,
  destinataire        jsonb NOT NULL,
  statut              text NOT NULL DEFAULT 'EMISE' CHECK (statut IN ('EMISE', 'PAYEE', 'ANNULEE')),
  payee_le            date,
  reference_paiement  text,
  motif_annulation    text,
  modifie_par_nom     text,
  emise_le            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (annee, rang),
  CHECK ((statut = 'PAYEE') = (payee_le IS NOT NULL AND reference_paiement IS NOT NULL)),
  CHECK ((statut = 'ANNULEE') = (motif_annulation IS NOT NULL))
);

CREATE TABLE lignes_facture (
  facture_id        uuid NOT NULL REFERENCES factures (id),
  rang              smallint NOT NULL,
  libelle           text NOT NULL,
  quantite          integer NOT NULL,
  prix_unitaire_ht  bigint NOT NULL,
  montant_ht        bigint NOT NULL,
  PRIMARY KEY (facture_id, rang)
);

-- ---------------------------------------------------------------- Protections

CREATE FUNCTION proteger_releve() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'REGISTRE: un relevé ne se supprime pas (l''annuler)' USING ERRCODE = 'P0001';
  END IF;
  IF (NEW.emf_id, NEW.periode, NEW.convention_reference, NEW.part_ntemo_pct, NEW.total_commissions, NEW.part_ntemo, NEW.montant_ht,
      NEW.etabli_par, NEW.etabli_le)
     IS DISTINCT FROM
     (OLD.emf_id, OLD.periode, OLD.convention_reference, OLD.part_ntemo_pct, OLD.total_commissions, OLD.part_ntemo, OLD.montant_ht,
      OLD.etabli_par, OLD.etabli_le) THEN
    RAISE EXCEPTION 'REGISTRE: le contenu d''un relevé ne se modifie pas (l''annuler et en établir un autre)' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.statut <> OLD.statut AND NOT (
       (OLD.statut = 'BROUILLON' AND NEW.statut IN ('ENVOYE', 'ANNULE'))
    OR (OLD.statut = 'ENVOYE' AND NEW.statut IN ('VALIDE', 'CONTESTE', 'ANNULE'))
    OR (OLD.statut = 'CONTESTE' AND NEW.statut = 'ANNULE')) THEN
    RAISE EXCEPTION 'REGISTRE: transition de relevé interdite % -> %', OLD.statut, NEW.statut USING ERRCODE = 'P0001';
  END IF;
  IF NEW.statut = OLD.statut AND OLD.statut IN ('VALIDE', 'ANNULE') THEN
    RAISE EXCEPTION 'REGISTRE: relevé figé (%)', OLD.statut USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER releves_protection BEFORE UPDATE OR DELETE ON releves_commissions
  FOR EACH ROW EXECUTE FUNCTION proteger_releve();

-- Lignes et commissions : ajoutées seulement sur un relevé en brouillon ; les commissions d'un
-- relevé annulé sont retirées (pour pouvoir facturer ces opérations dans le relevé corrigé).
CREATE FUNCTION proteger_contenu_releve() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  st text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'REGISTRE: % ne se modifie pas', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT statut INTO st FROM releves_commissions WHERE id = NEW.releve_id;
    IF st <> 'BROUILLON' THEN
      RAISE EXCEPTION 'REGISTRE: contenu ajouté seulement à un relevé en brouillon' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  SELECT statut INTO st FROM releves_commissions WHERE id = OLD.releve_id;
  IF TG_TABLE_NAME = 'lignes_releve_commissions' OR st <> 'ANNULE' THEN
    RAISE EXCEPTION 'REGISTRE: contenu d''un relevé : suppression interdite' USING ERRCODE = 'P0001';
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER lignes_releve_commissions_protection BEFORE INSERT OR UPDATE OR DELETE ON lignes_releve_commissions
  FOR EACH ROW EXECUTE FUNCTION proteger_contenu_releve();
CREATE TRIGGER commissions_protection BEFORE INSERT OR UPDATE OR DELETE ON commissions
  FOR EACH ROW EXECUTE FUNCTION proteger_contenu_releve();

-- Facture : numéro continu, contenu figé, seuls le paiement ou l'annulation s'enregistrent.
CREATE FUNCTION proteger_facture() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'REGISTRE: une facture ne se supprime pas (l''annuler)' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'INSERT' THEN
    -- Le rang doit être exactement le suivant du compteur de l'année : aucun trou possible.
    IF NOT EXISTS (SELECT 1 FROM compteurs_factures WHERE annee = NEW.annee AND dernier = NEW.rang) THEN
      RAISE EXCEPTION 'REGISTRE: numéro de facture hors séquence' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.statut <> 'EMISE' THEN
      RAISE EXCEPTION 'REGISTRE: une facture est émise avant d''être payée ou annulée' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.numero, NEW.annee, NEW.rang, NEW.emf_id, NEW.releve_id, NEW.periode, NEW.date_emission, NEW.date_echeance, NEW.montant_ht,
      NEW.taux_tva, NEW.montant_tva, NEW.montant_ttc, NEW.emetteur, NEW.destinataire, NEW.emise_le)
     IS DISTINCT FROM
     (OLD.numero, OLD.annee, OLD.rang, OLD.emf_id, OLD.releve_id, OLD.periode, OLD.date_emission, OLD.date_echeance, OLD.montant_ht,
      OLD.taux_tva, OLD.montant_tva, OLD.montant_ttc, OLD.emetteur, OLD.destinataire, OLD.emise_le) THEN
    RAISE EXCEPTION 'REGISTRE: une facture émise ne se modifie pas' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.statut <> 'EMISE' THEN
    RAISE EXCEPTION 'REGISTRE: facture figée (%)', OLD.statut USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER factures_protection BEFORE INSERT OR UPDATE OR DELETE ON factures
  FOR EACH ROW EXECUTE FUNCTION proteger_facture();

CREATE TRIGGER lignes_facture_ajout_seul BEFORE UPDATE OR DELETE ON lignes_facture
  FOR EACH ROW EXECUTE FUNCTION interdire_modification();

-- Le compteur n'avance que d'un cran à la fois et ne recule jamais.
CREATE FUNCTION proteger_compteur() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND NEW.dernier <> OLD.dernier + 1) OR (TG_OP = 'INSERT' AND NEW.dernier <> 1) THEN
    RAISE EXCEPTION 'REGISTRE: le compteur de factures avance d''un en un' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER compteurs_factures_protection BEFORE INSERT OR UPDATE OR DELETE ON compteurs_factures
  FOR EACH ROW EXECUTE FUNCTION proteger_compteur();

-- Vérifié à la validation de la transaction : chaque numéro réservé correspond à une facture.
-- Avancer le compteur sans émettre de facture (ce qui créerait un trou) est donc impossible.
CREATE FUNCTION verifier_compteur() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM factures WHERE annee = NEW.annee AND rang = NEW.dernier) THEN
    RAISE EXCEPTION 'REGISTRE: numéro % de l''année % réservé sans facture (trou dans la numérotation)', NEW.dernier, NEW.annee
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER compteurs_factures_sans_trou AFTER INSERT OR UPDATE ON compteurs_factures
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verifier_compteur();
