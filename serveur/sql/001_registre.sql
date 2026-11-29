-- =====================================================================================
-- NTÊMO Fin : registre financier (miroir des comptes tenus par les EMF partenaires)
-- Décision : docs/decisions/001-registre-financier.md
--
-- Les règles qui protègent l'argent sont imposées PAR LA BASE, pas seulement par le code :
--   1. Partie double : pour chaque opération réussie, Σ débits = Σ crédits (vérifié à la validation
--      de la transaction).
--   2. Aucun crédit sans confirmation : des écritures n'existent que pour une opération RÉUSSIE (RG-02).
--   3. Unicité : une opération (reference_unique) et une confirmation d'opérateur (ref_operateur)
--      ne sont jamais enregistrées deux fois (SFD-02).
--   4. Écritures en ajout seul : ni modification ni suppression (SFD-10).
--   5. L'argent des clients et des groupes n'est jamais négatif ; le verrou posé sur le compte
--      empêche deux retraits simultanés de dépasser le solde.
--   6. Cycle de vie des opérations : seules les transitions prévues sont acceptées.
-- Montants : entiers en FCFA (XAF n'a pas de centimes).
-- =====================================================================================

CREATE SCHEMA IF NOT EXISTS registre;
SET search_path = registre;

-- ---------------------------------------------------------------- Comptes
CREATE TABLE comptes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  emf_id           text NOT NULL,
  type             text NOT NULL CHECK (type IN (
                     'EPARGNE_CLIENT', 'COFFRE', 'GROUPE_TONTINE', 'GARANTIE_TONTINE',
                     'GROUPE_COLLECTE', 'GROUPE_COMMUNAUTE', 'ATTENTE_RETRAIT',
                     'MARCHAND_MTN', 'MARCHAND_AIRTEL', 'BANQUE_EMF', 'CAISSE_AGENT',
                     'PRODUITS_EMF')),
  -- ACTIF (ce que l'EMF possède : comptes marchands, banque, caisse) : augmente au débit.
  -- PASSIF (ce que l'EMF doit aux clients et aux groupes) et PRODUIT : augmentent au crédit.
  nature           text NOT NULL GENERATED ALWAYS AS (
                     CASE
                       WHEN type IN ('MARCHAND_MTN', 'MARCHAND_AIRTEL', 'BANQUE_EMF', 'CAISSE_AGENT') THEN 'ACTIF'
                       WHEN type = 'PRODUITS_EMF' THEN 'PRODUIT'
                       ELSE 'PASSIF'
                     END) STORED,
  titulaire_type   text NOT NULL CHECK (titulaire_type IN ('UTILISATEUR', 'TONTINE', 'COLLECTE', 'COMMUNAUTE', 'EMF', 'AGENT')),
  titulaire_id     text NOT NULL,
  compte_parent_id uuid REFERENCES comptes (id),
  ref_core_banking text,
  devise           char(3) NOT NULL DEFAULT 'XAF' CHECK (devise = 'XAF'),
  solde            bigint NOT NULL DEFAULT 0,
  statut           text NOT NULL DEFAULT 'OUVERT' CHECK (statut IN ('OUVERT', 'GELE', 'CLOTURE')),
  ouvert_le        timestamptz NOT NULL DEFAULT now(),
  cloture_le       timestamptz,
  CHECK ((type = 'COFFRE') = (compte_parent_id IS NOT NULL)),
  -- L'argent des clients et des groupes ne peut jamais être négatif. Les comptes d'actif
  -- (marchands, banque, caisse) reflètent des comptes réels : un solde négatif y signale un
  -- retard de confirmation à rapprocher (RG-04), pas une dépense impossible.
  CONSTRAINT solde_non_negatif CHECK (
    solde >= 0 OR type IN ('MARCHAND_MTN', 'MARCHAND_AIRTEL', 'BANQUE_EMF', 'CAISSE_AGENT')),
  UNIQUE (emf_id, ref_core_banking)
);

-- Un seul compte d'épargne par client et par EMF ; un seul compte technique de chaque type par EMF.
CREATE UNIQUE INDEX comptes_epargne_unique ON comptes (emf_id, titulaire_id) WHERE type = 'EPARGNE_CLIENT';
CREATE UNIQUE INDEX comptes_techniques_uniques ON comptes (emf_id, type)
  WHERE type IN ('MARCHAND_MTN', 'MARCHAND_AIRTEL', 'PRODUITS_EMF', 'ATTENTE_RETRAIT');
CREATE INDEX comptes_titulaire ON comptes (titulaire_type, titulaire_id);

-- Le solde n'est modifié que par les écritures, jamais directement ; un coffre appartient au même EMF.
CREATE FUNCTION proteger_compte() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'REGISTRE: un compte ne se supprime pas (le clôturer)' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.solde <> 0 THEN
      RAISE EXCEPTION 'REGISTRE: un compte s''ouvre avec un solde nul' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.compte_parent_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM comptes p WHERE p.id = NEW.compte_parent_id AND p.emf_id = NEW.emf_id AND p.type = 'EPARGNE_CLIENT') THEN
      RAISE EXCEPTION 'REGISTRE: le compte parent doit être un compte d''épargne du même EMF' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.solde <> OLD.solde AND pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'REGISTRE: le solde ne se modifie que par des écritures' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.emf_id <> OLD.emf_id OR NEW.type <> OLD.type OR NEW.titulaire_id <> OLD.titulaire_id
     OR NEW.titulaire_type <> OLD.titulaire_type OR NEW.compte_parent_id IS DISTINCT FROM OLD.compte_parent_id THEN
    RAISE EXCEPTION 'REGISTRE: l''identité d''un compte ne change pas' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.ref_core_banking IS NOT NULL AND NEW.ref_core_banking IS DISTINCT FROM OLD.ref_core_banking THEN
    RAISE EXCEPTION 'REGISTRE: le numéro de compte chez l''EMF ne change pas' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.statut = 'CLOTURE' AND NEW.solde <> 0 THEN
    RAISE EXCEPTION 'REGISTRE: un compte ne se clôture qu''avec un solde nul' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.statut = 'CLOTURE' AND NEW.statut <> 'CLOTURE' THEN
    RAISE EXCEPTION 'REGISTRE: un compte clôturé ne se rouvre pas' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER comptes_protection BEFORE INSERT OR UPDATE OR DELETE ON comptes
  FOR EACH ROW EXECUTE FUNCTION proteger_compte();

-- ---------------------------------------------------------------- Opérations
CREATE TABLE operations (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Clé d'idempotence fournie par l'appelant : rejouer la même demande ne crée rien de plus.
  reference_unique     text NOT NULL UNIQUE CHECK (length(reference_unique) BETWEEN 8 AND 120),
  emf_id               text NOT NULL,
  type                 text NOT NULL CHECK (type IN (
                         'DEPOT_MM', 'RETRAIT_MM', 'RESERVATION_RETRAIT', 'LIBERATION_RESERVATION',
                         'DEPOT_ESPECES', 'ALIMENTATION_COFFRE', 'DEBLOCAGE_COFFRE', 'RETRAIT_ANTICIPE_COFFRE',
                         'COTISATION_TONTINE', 'VERSEMENT_TOUR', 'DEPOT_GARANTIE', 'RESTITUTION_GARANTIE',
                         'MOBILISATION_GARANTIE', 'PENALITE', 'CONTRIBUTION_COLLECTE', 'RETRAIT_COLLECTE',
                         'PAIEMENT_ABONNEMENT', 'TRANSFERT_INTERNE', 'REMONTEE_BANQUE', 'REAPPRO_MARCHAND')),
  statut               text NOT NULL DEFAULT 'INITIEE'
                         CHECK (statut IN ('INITIEE', 'EN_ATTENTE_OPERATEUR', 'REUSSIE', 'ECHOUEE', 'ANNULEE')),
  montant              bigint NOT NULL CHECK (montant > 0),
  frais                bigint NOT NULL DEFAULT 0 CHECK (frais >= 0),
  canal                text NOT NULL CHECK (canal IN ('APP', 'WEB', 'AGENT', 'USSD', 'SYSTEME')),
  initiateur_type      text NOT NULL CHECK (initiateur_type IN ('UTILISATEUR', 'PERSONNEL', 'AGENT', 'SYSTEME')),
  initiateur_id        text NOT NULL,
  operateur            text CHECK (operateur IN ('MTN', 'AIRTEL')),
  numero_mobile_money  text,
  ref_operateur        text,
  contexte_type        text,
  contexte_id          text,
  operation_parente_id uuid REFERENCES operations (id),
  motif_echec          text,
  initiee_le           timestamptz NOT NULL DEFAULT now(),
  terminee_le          timestamptz,
  UNIQUE (operateur, ref_operateur),
  CHECK ((type IN ('DEPOT_MM', 'RETRAIT_MM')) = (operateur IS NOT NULL)),
  CHECK (statut NOT IN ('ECHOUEE', 'ANNULEE') OR motif_echec IS NOT NULL)
);
CREATE INDEX operations_emf_date ON operations (emf_id, initiee_le DESC);
CREATE INDEX operations_statut ON operations (statut) WHERE statut IN ('INITIEE', 'EN_ATTENTE_OPERATEUR');

-- Ce qui sera écrit si l'opération réussit, fixé dès sa création (et donc vérifiable à l'avance).
CREATE TABLE mouvements_prevus (
  operation_id uuid NOT NULL REFERENCES operations (id),
  rang         smallint NOT NULL,
  compte_id    uuid NOT NULL REFERENCES comptes (id),
  sens         text NOT NULL CHECK (sens IN ('DEBIT', 'CREDIT')),
  montant      bigint NOT NULL CHECK (montant > 0),
  PRIMARY KEY (operation_id, rang)
);

CREATE FUNCTION proteger_operation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'REGISTRE: une opération ne se supprime pas' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.statut <> 'INITIEE' THEN
      RAISE EXCEPTION 'REGISTRE: une opération commence au statut INITIEE' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  -- Ce qui définit l'opération ne change jamais.
  IF (NEW.reference_unique, NEW.emf_id, NEW.type, NEW.montant, NEW.frais, NEW.canal, NEW.initiateur_type,
      NEW.initiateur_id, NEW.operateur, NEW.numero_mobile_money, NEW.contexte_type, NEW.contexte_id,
      NEW.operation_parente_id, NEW.initiee_le)
     IS DISTINCT FROM
     (OLD.reference_unique, OLD.emf_id, OLD.type, OLD.montant, OLD.frais, OLD.canal, OLD.initiateur_type,
      OLD.initiateur_id, OLD.operateur, OLD.numero_mobile_money, OLD.contexte_type, OLD.contexte_id,
      OLD.operation_parente_id, OLD.initiee_le) THEN
    RAISE EXCEPTION 'REGISTRE: les données d''une opération ne se modifient pas' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.ref_operateur IS NOT NULL AND NEW.ref_operateur IS DISTINCT FROM OLD.ref_operateur THEN
    RAISE EXCEPTION 'REGISTRE: la référence de l''opérateur ne change pas' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.statut <> OLD.statut THEN
    IF NOT (
         (OLD.statut = 'INITIEE' AND NEW.statut IN ('EN_ATTENTE_OPERATEUR', 'REUSSIE', 'ECHOUEE', 'ANNULEE'))
      OR (OLD.statut = 'EN_ATTENTE_OPERATEUR' AND NEW.statut IN ('REUSSIE', 'ECHOUEE'))) THEN
      RAISE EXCEPTION 'REGISTRE: transition interdite % -> %', OLD.statut, NEW.statut USING ERRCODE = 'P0001';
    END IF;
    -- Une opération mobile money ne réussit que sur confirmation de l'opérateur (référence obligatoire).
    IF NEW.statut = 'REUSSIE' AND NEW.operateur IS NOT NULL AND NEW.ref_operateur IS NULL THEN
      RAISE EXCEPTION 'REGISTRE: confirmation de l''opérateur obligatoire' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.statut IN ('REUSSIE', 'ECHOUEE', 'ANNULEE') THEN
      NEW.terminee_le := now();
    END IF;
  ELSIF OLD.statut IN ('REUSSIE', 'ECHOUEE', 'ANNULEE') THEN
    RAISE EXCEPTION 'REGISTRE: une opération terminée est figée' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER operations_protection BEFORE INSERT OR UPDATE OR DELETE ON operations
  FOR EACH ROW EXECUTE FUNCTION proteger_operation();

CREATE FUNCTION proteger_mouvements_prevus() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  op operations;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'REGISTRE: les mouvements prévus ne se modifient pas' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO op FROM operations WHERE id = NEW.operation_id;
  IF op.statut <> 'INITIEE' THEN
    RAISE EXCEPTION 'REGISTRE: mouvements prévus seulement à la création de l''opération' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM comptes c WHERE c.id = NEW.compte_id AND c.emf_id = op.emf_id) THEN
    RAISE EXCEPTION 'REGISTRE: compte d''un autre EMF' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER mouvements_prevus_protection BEFORE INSERT OR UPDATE OR DELETE ON mouvements_prevus
  FOR EACH ROW EXECUTE FUNCTION proteger_mouvements_prevus();

-- ---------------------------------------------------------------- Écritures (ajout seul)
CREATE TABLE ecritures (
  id           bigserial PRIMARY KEY,
  operation_id uuid NOT NULL REFERENCES operations (id),
  compte_id    uuid NOT NULL REFERENCES comptes (id),
  sens         text NOT NULL CHECK (sens IN ('DEBIT', 'CREDIT')),
  montant      bigint NOT NULL CHECK (montant > 0),
  solde_apres  bigint NOT NULL,
  cree_le      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ecritures_compte ON ecritures (compte_id, id);
CREATE INDEX ecritures_operation ON ecritures (operation_id);

-- Chaque écriture met à jour le solde du compte, sous verrou (UPDATE … RETURNING).
-- Deux retraits simultanés sur le même compte s'exécutent l'un après l'autre : le second voit
-- le solde déjà diminué et échoue sur la contrainte solde_non_negatif.
CREATE FUNCTION appliquer_ecriture() RETURNS trigger LANGUAGE plpgsql AS $$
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
  delta := CASE WHEN (cpt.nature = 'ACTIF') = (NEW.sens = 'DEBIT') THEN NEW.montant ELSE -NEW.montant END;
  UPDATE comptes SET solde = solde + delta WHERE id = NEW.compte_id RETURNING solde INTO NEW.solde_apres;
  RETURN NEW;
END $$;

CREATE TRIGGER ecritures_application BEFORE INSERT OR UPDATE OR DELETE ON ecritures
  FOR EACH ROW EXECUTE FUNCTION appliquer_ecriture();

-- Vérification différée (à la validation de la transaction) :
-- une opération a des écritures si et seulement si elle est RÉUSSIE, et elles sont équilibrées.
CREATE FUNCTION verifier_operation(op_id uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  st text;
  nb integer;
  debits bigint;
  credits bigint;
BEGIN
  SELECT statut INTO st FROM operations WHERE id = op_id;
  SELECT count(*),
         coalesce(sum(montant) FILTER (WHERE sens = 'DEBIT'), 0),
         coalesce(sum(montant) FILTER (WHERE sens = 'CREDIT'), 0)
    INTO nb, debits, credits
    FROM ecritures WHERE operation_id = op_id;
  IF st = 'REUSSIE' AND nb < 2 THEN
    RAISE EXCEPTION 'REGISTRE: opération réussie sans écritures (%)', op_id USING ERRCODE = 'P0001';
  END IF;
  IF st <> 'REUSSIE' AND nb > 0 THEN
    RAISE EXCEPTION 'REGISTRE: écritures sur une opération non réussie (%) : aucun crédit sans confirmation', op_id
      USING ERRCODE = 'P0001';
  END IF;
  IF debits <> credits THEN
    RAISE EXCEPTION 'REGISTRE: opération % déséquilibrée (débits %, crédits %)', op_id, debits, credits USING ERRCODE = 'P0001';
  END IF;
END $$;

CREATE FUNCTION verifier_operation_differee() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Deux branches distinctes : NEW n'a pas les mêmes colonnes selon la table.
  IF TG_TABLE_NAME = 'ecritures' THEN
    PERFORM verifier_operation(NEW.operation_id);
  ELSE
    PERFORM verifier_operation(NEW.id);
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER ecritures_equilibre AFTER INSERT ON ecritures
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verifier_operation_differee();
CREATE CONSTRAINT TRIGGER operations_equilibre AFTER UPDATE OF statut ON operations
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verifier_operation_differee();

-- ---------------------------------------------------------------- Confirmations des opérateurs
CREATE TABLE callbacks_operateur (
  id               bigserial PRIMARY KEY,
  operateur        text NOT NULL CHECK (operateur IN ('MTN', 'AIRTEL')),
  ref_externe      text NOT NULL,
  operation_id     uuid REFERENCES operations (id),
  statut_operateur text NOT NULL,
  montant          bigint,
  signature_valide boolean NOT NULL,
  payload          jsonb NOT NULL,
  resultat         text NOT NULL,
  recu_le          timestamptz NOT NULL DEFAULT now()
);
-- L'opérateur peut renvoyer la même confirmation : elle n'est traitée qu'une fois.
-- Seules les confirmations à la signature VALIDE comptent : une fausse confirmation envoyée en
-- premier avec la référence d'un vrai paiement ne peut pas bloquer la vraie.
CREATE UNIQUE INDEX callbacks_uniques ON callbacks_operateur (operateur, ref_externe) WHERE signature_valide;

CREATE FUNCTION interdire_modification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'REGISTRE: % est en ajout seul', TG_TABLE_NAME USING ERRCODE = 'P0001';
END $$;

CREATE TRIGGER callbacks_ajout_seul BEFORE UPDATE OR DELETE ON callbacks_operateur
  FOR EACH ROW EXECUTE FUNCTION interdire_modification();

-- Aucune troncature des tables d'historique.
CREATE TRIGGER ecritures_sans_troncature BEFORE TRUNCATE ON ecritures
  FOR EACH STATEMENT EXECUTE FUNCTION interdire_modification();
CREATE TRIGGER operations_sans_troncature BEFORE TRUNCATE ON operations
  FOR EACH STATEMENT EXECUTE FUNCTION interdire_modification();
CREATE TRIGGER callbacks_sans_troncature BEFORE TRUNCATE ON callbacks_operateur
  FOR EACH STATEMENT EXECUTE FUNCTION interdire_modification();
