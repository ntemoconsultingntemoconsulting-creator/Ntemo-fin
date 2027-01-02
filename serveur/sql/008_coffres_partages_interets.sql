-- Coffres partagés [COF-05] et rémunération des coffres bloqués [COF-06].
--
-- Partage : le propriétaire ouvre son coffre à d'autres clients du même EMF avec un code. Les
-- participants versent depuis leur propre épargne ; l'argent versé appartient au propriétaire, seul
-- à pouvoir retirer ou clôturer.
--
-- Rémunération : un coffre bloqué rapporte des intérêts au taux annuel de l'EMF, figé à la création.
-- Ils courent chaque jour sur le solde de fin de journée (heure de Brazzaville), jusqu'à la date de
-- déblocage, et sont versés dans le coffre au début de chaque mois (et à la date de déblocage).
-- L'EMF les paie : débit de son compte de charges CHARGES_EMF, crédit du coffre.

-- ---------------------------------------------------------------- Compte de charges de l'EMF
ALTER TABLE comptes DROP CONSTRAINT comptes_type_check;
ALTER TABLE comptes ADD CONSTRAINT comptes_type_check CHECK (type IN (
  'EPARGNE_CLIENT', 'COFFRE', 'GROUPE_TONTINE', 'GARANTIE_TONTINE',
  'GROUPE_COLLECTE', 'GROUPE_COMMUNAUTE', 'ATTENTE_RETRAIT',
  'MARCHAND_MTN', 'MARCHAND_AIRTEL', 'BANQUE_EMF', 'CAISSE_AGENT',
  'PRODUITS_EMF', 'CHARGES_EMF'));

-- CHARGE (ce que l'EMF dépense, comme les intérêts versés) : augmente au débit, comme un actif.
ALTER TABLE comptes ALTER COLUMN nature SET EXPRESSION AS (
  CASE
    WHEN type IN ('MARCHAND_MTN', 'MARCHAND_AIRTEL', 'BANQUE_EMF', 'CAISSE_AGENT') THEN 'ACTIF'
    WHEN type = 'PRODUITS_EMF' THEN 'PRODUIT'
    WHEN type = 'CHARGES_EMF' THEN 'CHARGE'
    ELSE 'PASSIF'
  END);

DROP INDEX comptes_techniques_uniques;
CREATE UNIQUE INDEX comptes_techniques_uniques ON comptes (emf_id, type)
  WHERE type IN ('MARCHAND_MTN', 'MARCHAND_AIRTEL', 'PRODUITS_EMF', 'CHARGES_EMF', 'ATTENTE_RETRAIT');

CREATE OR REPLACE FUNCTION appliquer_ecriture() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  op operations;
  cpt comptes;
  delta bigint;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'REGISTRE: une écriture ne se modifie ni ne se supprime (SFD-10)' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO op FROM operations WHERE id = NEW.operation_id;
  IF op.statut NOT IN ('INITIEE', 'EN_ATTENTE_OPERATEUR') THEN
    RAISE EXCEPTION 'REGISTRE: écriture sur une opération déjà terminée' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO cpt FROM comptes WHERE id = NEW.compte_id;
  IF cpt.emf_id <> op.emf_id THEN
    RAISE EXCEPTION 'REGISTRE: écriture sur le compte d''un autre EMF' USING ERRCODE = 'P0001';
  END IF;
  IF cpt.statut <> 'OUVERT' THEN
    RAISE EXCEPTION 'REGISTRE: compte % non ouvert (%)', cpt.id, cpt.statut USING ERRCODE = 'P0001';
  END IF;
  delta := CASE WHEN (cpt.nature IN ('ACTIF', 'CHARGE')) = (NEW.sens = 'DEBIT') THEN NEW.montant ELSE -NEW.montant END;
  UPDATE comptes SET solde = solde + delta WHERE id = NEW.compte_id RETURNING solde INTO NEW.solde_apres;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------- Nouveau type d'opération
ALTER TABLE operations DROP CONSTRAINT operations_type_check;
ALTER TABLE operations ADD CONSTRAINT operations_type_check CHECK (type IN (
  'DEPOT_MM', 'RETRAIT_MM', 'RESERVATION_RETRAIT', 'LIBERATION_RESERVATION',
  'DEPOT_ESPECES', 'ALIMENTATION_COFFRE', 'DEBLOCAGE_COFFRE', 'RETRAIT_ANTICIPE_COFFRE', 'INTERETS_COFFRE',
  'COTISATION_TONTINE', 'VERSEMENT_TOUR', 'DEPOT_GARANTIE', 'RESTITUTION_GARANTIE',
  'MOBILISATION_GARANTIE', 'PENALITE', 'CONTRIBUTION_COLLECTE', 'RETRAIT_COLLECTE',
  'PAIEMENT_ABONNEMENT', 'TRANSFERT_INTERNE', 'REMONTEE_BANQUE', 'REAPPRO_MARCHAND'));

-- Versements de chaque participant d'un coffre partagé (et, plus tard, tout ce qui vise un contexte).
CREATE INDEX operations_contexte ON operations (contexte_type, contexte_id) WHERE contexte_type IS NOT NULL;

-- ---------------------------------------------------------------- Coffres : taux et partage
ALTER TABLE coffres
  -- Taux annuel (en %) figé à la création ; 0 pour un coffre libre ou si l'EMF ne rémunère pas.
  ADD COLUMN taux_remuneration numeric(5, 2) NOT NULL DEFAULT 0 CHECK (taux_remuneration BETWEEN 0 AND 20),
  -- Code d'invitation (8 caractères) tant que le coffre est partagé ; NULL sinon.
  ADD COLUMN code_partage text UNIQUE CHECK (code_partage IS NULL OR code_partage ~ '^[A-Z2-9]{8}$'),
  ADD CONSTRAINT coffres_taux_si_bloque CHECK (est_bloque OR taux_remuneration = 0);

CREATE OR REPLACE FUNCTION proteger_coffre() RETURNS trigger LANGUAGE plpgsql AS $$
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
     OR NEW.taux_remuneration <> OLD.taux_remuneration
     OR NEW.reference_creation <> OLD.reference_creation OR NEW.cree_le <> OLD.cree_le THEN
    RAISE EXCEPTION 'REGISTRE: ni le blocage, ni la date de déblocage, ni le taux, ni le titulaire d''un coffre ne changent' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.statut = 'CLOTURE' AND (NEW.statut <> 'CLOTURE' OR NEW.nom <> OLD.nom OR NEW.categorie <> OLD.categorie
     OR NEW.montant_objectif IS DISTINCT FROM OLD.montant_objectif OR NEW.code_partage IS NOT NULL) THEN
    RAISE EXCEPTION 'REGISTRE: un coffre clôturé ne change plus' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.statut = 'CLOTURE' AND OLD.statut = 'ACTIF' AND (SELECT solde FROM comptes WHERE id = NEW.compte_id) <> 0 THEN
    RAISE EXCEPTION 'REGISTRE: un coffre ne se clôture que vide' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------- Participants d'un coffre partagé
-- Une ligne par personne invitée (le propriétaire n'y figure pas). Quitter ou être retiré garde la
-- ligne (RETIRE) : les versements passés restent attribués. Revenir avec un code la réactive.
CREATE TABLE coffre_participants (
  coffre_id      uuid NOT NULL REFERENCES coffres (id),
  utilisateur_id text NOT NULL,
  -- Nom affiché aux autres, recopié de la fiche au moment où la personne rejoint.
  nom            text NOT NULL CHECK (length(btrim(nom)) BETWEEN 1 AND 80),
  statut         text NOT NULL DEFAULT 'ACTIF' CHECK (statut IN ('ACTIF', 'RETIRE')),
  rejoint_le     timestamptz NOT NULL DEFAULT now(),
  retire_le      timestamptz,
  PRIMARY KEY (coffre_id, utilisateur_id),
  CHECK ((statut = 'RETIRE') = (retire_le IS NOT NULL))
);
CREATE INDEX coffre_participants_utilisateur ON coffre_participants (utilisateur_id) WHERE statut = 'ACTIF';

CREATE FUNCTION proteger_participant() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  k coffres;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'REGISTRE: un participant ne se supprime pas (le retirer)' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.coffre_id <> OLD.coffre_id OR NEW.utilisateur_id <> OLD.utilisateur_id) THEN
    RAISE EXCEPTION 'REGISTRE: un participant ne change pas de coffre' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.statut = 'ACTIF' THEN
    SELECT * INTO k FROM coffres WHERE id = NEW.coffre_id;
    IF k.statut <> 'ACTIF' THEN
      RAISE EXCEPTION 'REGISTRE: ce coffre est clôturé' USING ERRCODE = 'P0001';
    END IF;
    IF k.utilisateur_id = NEW.utilisateur_id THEN
      RAISE EXCEPTION 'REGISTRE: le propriétaire n''est pas un participant de son coffre' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER coffre_participants_protection BEFORE INSERT OR UPDATE OR DELETE ON coffre_participants
  FOR EACH ROW EXECUTE FUNCTION proteger_participant();

-- ---------------------------------------------------------------- Intérêts des coffres bloqués
-- Une ligne par période calculée [periode_debut, periode_fin[ (dates de Brazzaville), même si le
-- montant est nul : une période n'est jamais calculée deux fois.
CREATE TABLE interets_coffres (
  coffre_id     uuid NOT NULL REFERENCES coffres (id),
  periode_debut date NOT NULL,
  periode_fin   date NOT NULL,
  taux          numeric(5, 2) NOT NULL CHECK (taux > 0 AND taux <= 20),
  -- Somme des soldes de fin de journée de la période (FCFA × jours).
  nombres       numeric NOT NULL CHECK (nombres >= 0),
  montant       bigint NOT NULL CHECK (montant >= 0),
  operation_id  uuid UNIQUE REFERENCES operations (id),
  calcule_le    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (coffre_id, periode_debut),
  CHECK (periode_fin > periode_debut),
  CHECK ((montant > 0) = (operation_id IS NOT NULL))
);

CREATE FUNCTION proteger_interets() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'REGISTRE: des intérêts calculés ne se modifient ni ne se suppriment' USING ERRCODE = 'P0001';
END $$;

CREATE TRIGGER interets_coffres_ajout_seul BEFORE UPDATE OR DELETE ON interets_coffres
  FOR EACH ROW EXECUTE FUNCTION proteger_interets();
