-- Coffres d'épargne du client [COF-01..04] et déblocage anticipé [RG-08].
--
-- L'argent d'un coffre est dans un compte COFFRE (sous-compte du compte d'épargne, 001_registre.sql) :
-- le montant épargné se lit dans comptes.solde, il n'est jamais recopié ici.
-- Un coffre BLOQUÉ ne se vide pas avant sa date de déblocage, sauf par une demande de déblocage
-- anticipé : frais et délai fixés par l'EMF, figés dans la demande au moment où elle est faite.

CREATE TABLE coffres (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  compte_id          uuid NOT NULL UNIQUE REFERENCES comptes (id),
  emf_id             text NOT NULL,
  utilisateur_id     text NOT NULL,
  nom                text NOT NULL CHECK (length(btrim(nom)) BETWEEN 2 AND 40),
  categorie          text NOT NULL CHECK (categorie IN ('MAISON', 'ETUDES', 'VEHICULE', 'VOYAGE', 'URGENCE', 'COMMERCE', 'FETE', 'AUTRE')),
  montant_objectif   bigint CHECK (montant_objectif IS NULL OR montant_objectif > 0),
  -- Date de déblocage (heure de Brazzaville) : obligatoire pour un coffre bloqué.
  date_cible         date,
  est_bloque         boolean NOT NULL DEFAULT false,
  statut             text NOT NULL DEFAULT 'ACTIF' CHECK (statut IN ('ACTIF', 'CLOTURE')),
  -- Clé d'idempotence de la création : un double appui ne crée pas deux coffres.
  reference_creation text NOT NULL UNIQUE CHECK (length(reference_creation) BETWEEN 8 AND 120),
  cree_le            timestamptz NOT NULL DEFAULT now(),
  cloture_le         timestamptz,
  CHECK (NOT est_bloque OR date_cible IS NOT NULL),
  CHECK ((statut = 'CLOTURE') = (cloture_le IS NOT NULL))
);
CREATE INDEX coffres_utilisateur ON coffres (emf_id, utilisateur_id) WHERE statut = 'ACTIF';

-- Le compte doit être un COFFRE du même EMF, au client lui-même. Seule la clôture est permise ensuite :
-- un blocage ne se lève pas et une date de déblocage ne se change pas.
CREATE FUNCTION proteger_coffre() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  k record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'REGISTRE: un coffre ne se supprime pas (le clôturer)' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO k FROM comptes WHERE id = NEW.compte_id;
    IF k.type <> 'COFFRE' OR k.emf_id <> NEW.emf_id OR k.titulaire_id <> NEW.utilisateur_id OR k.titulaire_type <> 'UTILISATEUR' THEN
      RAISE EXCEPTION 'REGISTRE: un coffre repose sur un compte COFFRE du même client et du même EMF' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.statut <> 'ACTIF' THEN
      RAISE EXCEPTION 'REGISTRE: un coffre se crée actif' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.compte_id <> OLD.compte_id OR NEW.emf_id <> OLD.emf_id OR NEW.utilisateur_id <> OLD.utilisateur_id
     OR NEW.est_bloque <> OLD.est_bloque OR NEW.date_cible IS DISTINCT FROM OLD.date_cible
     OR NEW.reference_creation <> OLD.reference_creation OR NEW.cree_le <> OLD.cree_le THEN
    RAISE EXCEPTION 'REGISTRE: ni le blocage, ni la date de déblocage, ni le titulaire d''un coffre ne changent' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.statut = 'CLOTURE' AND (NEW.statut <> 'CLOTURE' OR NEW.nom <> OLD.nom OR NEW.categorie <> OLD.categorie
     OR NEW.montant_objectif IS DISTINCT FROM OLD.montant_objectif) THEN
    RAISE EXCEPTION 'REGISTRE: un coffre clôturé ne change plus' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.statut = 'CLOTURE' AND OLD.statut = 'ACTIF' AND (SELECT solde FROM comptes WHERE id = NEW.compte_id) <> 0 THEN
    RAISE EXCEPTION 'REGISTRE: un coffre ne se clôture que vide' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER coffres_protection BEFORE INSERT OR UPDATE OR DELETE ON coffres
  FOR EACH ROW EXECUTE FUNCTION proteger_coffre();

-- ---------------------------------------------------------------- Déblocage anticipé [RG-08]
CREATE TABLE demandes_deblocage (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  coffre_id     uuid NOT NULL REFERENCES coffres (id),
  -- Montant retiré du coffre ; le client reçoit montant - frais sur son épargne.
  montant       bigint NOT NULL CHECK (montant > 0),
  frais         bigint NOT NULL CHECK (frais >= 0),
  frais_pct     numeric(5, 2) NOT NULL CHECK (frais_pct BETWEEN 0 AND 100),
  delai_jours   integer NOT NULL CHECK (delai_jours BETWEEN 0 AND 365),
  disponible_le timestamptz NOT NULL,
  statut        text NOT NULL DEFAULT 'EN_DELAI' CHECK (statut IN ('EN_DELAI', 'EXECUTEE', 'ANNULEE')),
  operation_id  uuid UNIQUE REFERENCES operations (id),
  reference     text NOT NULL UNIQUE CHECK (length(reference) BETWEEN 8 AND 120),
  demandee_le   timestamptz NOT NULL DEFAULT now(),
  terminee_le   timestamptz,
  CHECK (frais < montant),
  CHECK ((statut = 'EXECUTEE') = (operation_id IS NOT NULL)),
  CHECK ((statut = 'EN_DELAI') = (terminee_le IS NULL))
);
-- Une seule demande en cours par coffre : l'argent qu'elle vise reste dans le coffre jusqu'à l'exécution.
CREATE UNIQUE INDEX demandes_deblocage_une_en_cours ON demandes_deblocage (coffre_id) WHERE statut = 'EN_DELAI';
CREATE INDEX demandes_deblocage_echeance ON demandes_deblocage (disponible_le) WHERE statut = 'EN_DELAI';

-- Seule transition permise : EN_DELAI → EXECUTEE ou ANNULEE. Les conditions (montant, frais, délai) restent figées.
CREATE FUNCTION proteger_demande_deblocage() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'REGISTRE: une demande de déblocage ne se supprime pas (l''annuler)' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.statut <> 'EN_DELAI' THEN
      RAISE EXCEPTION 'REGISTRE: une demande de déblocage se crée en délai' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.statut <> 'EN_DELAI' THEN
    RAISE EXCEPTION 'REGISTRE: cette demande de déblocage est déjà terminée' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.coffre_id <> OLD.coffre_id OR NEW.montant <> OLD.montant OR NEW.frais <> OLD.frais OR NEW.frais_pct <> OLD.frais_pct
     OR NEW.delai_jours <> OLD.delai_jours OR NEW.disponible_le <> OLD.disponible_le OR NEW.reference <> OLD.reference
     OR NEW.demandee_le <> OLD.demandee_le THEN
    RAISE EXCEPTION 'REGISTRE: les conditions d''une demande de déblocage ne changent pas' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER demandes_deblocage_protection BEFORE INSERT OR UPDATE OR DELETE ON demandes_deblocage
  FOR EACH ROW EXECUTE FUNCTION proteger_demande_deblocage();
