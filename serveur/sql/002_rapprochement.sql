-- =====================================================================================
-- NTÊMO Fin : rapprochement quotidien et trésorerie [EMF-04, EMF-10, RG-04, SFD-06]
--
-- Chaque jour, pour chaque EMF, les opérations mobile money du registre sont comparées aux
-- relevés des comptes marchands MTN et Airtel. Garanties imposées PAR LA BASE :
--   1. Une journée ne se clôture pas tant qu'un écart n'est pas justifié (RG-04).
--   2. Une journée clôturée est figée : ni relevé, ni écart, ni justification ne changent.
--   3. Une justification, une fois donnée, ne se modifie ni ne s'efface.
-- =====================================================================================
SET search_path = registre;

CREATE TABLE rapprochements (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  emf_id                 text NOT NULL,
  journee                date NOT NULL,
  statut                 text NOT NULL DEFAULT 'EN_COURS' CHECK (statut IN ('EN_COURS', 'ECARTS', 'JUSTIFIE', 'CLOTURE')),
  -- Relevés importés (un par opérateur au plus), avec qui les a importés.
  releve_mtn_importe_le    timestamptz,
  releve_airtel_importe_le timestamptz,
  -- Photographie de trésorerie à la clôture [EMF-10] : soldes constatés chez l'opérateur et à la banque.
  solde_constate_mtn     bigint,
  solde_constate_airtel  bigint,
  solde_constate_banque  bigint,
  encours_clients        bigint,
  cree_par               text NOT NULL,
  cree_le                timestamptz NOT NULL DEFAULT now(),
  cloture_par            text,
  cloture_par_nom        text,
  cloture_le             timestamptz,
  UNIQUE (emf_id, journee),
  CHECK ((statut = 'CLOTURE') = (cloture_le IS NOT NULL)),
  CHECK (statut <> 'CLOTURE' OR (cloture_par IS NOT NULL AND encours_clients IS NOT NULL))
);

-- Lignes des relevés des opérateurs, telles qu'importées.
CREATE TABLE lignes_releve (
  id               bigserial PRIMARY KEY,
  rapprochement_id uuid NOT NULL REFERENCES rapprochements (id),
  operateur        text NOT NULL CHECK (operateur IN ('MTN', 'AIRTEL')),
  ref_operateur    text NOT NULL,
  -- Du point de vue du compte marchand : ENTREE (dépôt d'un client), SORTIE (retrait payé au client).
  sens             text NOT NULL CHECK (sens IN ('ENTREE', 'SORTIE')),
  montant          bigint NOT NULL CHECK (montant > 0),
  horodatage       timestamptz NOT NULL
);
CREATE INDEX lignes_releve_rapprochement ON lignes_releve (rapprochement_id, operateur);

CREATE TABLE ecarts_rapprochement (
  id                 bigserial PRIMARY KEY,
  rapprochement_id   uuid NOT NULL REFERENCES rapprochements (id),
  operateur          text NOT NULL CHECK (operateur IN ('MTN', 'AIRTEL')),
  type_ecart         text NOT NULL CHECK (type_ecart IN ('MANQUANT_PLATEFORME', 'MANQUANT_OPERATEUR', 'MONTANT_DIFFERENT', 'DOUBLON')),
  operation_id       uuid REFERENCES operations (id),
  ref_operateur      text,
  montant_plateforme bigint,
  montant_operateur  bigint,
  detail             text NOT NULL,
  justification      text CHECK (justification IS NULL OR length(btrim(justification)) >= 20),
  resolu_par         text,
  resolu_par_nom     text,
  resolu_le          timestamptz,
  CHECK ((justification IS NULL) = (resolu_le IS NULL) AND (resolu_le IS NULL) = (resolu_par IS NULL))
);
CREATE INDEX ecarts_rapprochement_journee ON ecarts_rapprochement (rapprochement_id);

-- Une journée clôturée est figée ; on ne clôture pas avec un écart non justifié.
CREATE FUNCTION proteger_rapprochement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'REGISTRE: un rapprochement ne se supprime pas' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.statut = 'CLOTURE' THEN
    RAISE EXCEPTION 'REGISTRE: journée clôturée, plus aucune modification' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.emf_id <> OLD.emf_id OR NEW.journee <> OLD.journee THEN
    RAISE EXCEPTION 'REGISTRE: l''identité d''un rapprochement ne change pas' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.statut = 'CLOTURE' AND EXISTS (
       SELECT 1 FROM ecarts_rapprochement WHERE rapprochement_id = NEW.id AND justification IS NULL) THEN
    RAISE EXCEPTION 'REGISTRE: clôture impossible, écart(s) non justifié(s) (RG-04)' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rapprochements_protection BEFORE UPDATE OR DELETE ON rapprochements
  FOR EACH ROW EXECUTE FUNCTION proteger_rapprochement();

-- Lignes de relevé et écarts : seulement sur une journée ouverte ; un écart justifié ne bouge plus.
CREATE FUNCTION proteger_detail_rapprochement() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  rid uuid;
BEGIN
  -- IF plutôt que CASE : NEW n'existe pas lors d'une suppression, OLD lors d'un ajout.
  IF TG_OP = 'DELETE' THEN
    rid := OLD.rapprochement_id;
  ELSE
    rid := NEW.rapprochement_id;
  END IF;
  IF (SELECT statut FROM rapprochements WHERE id = rid) = 'CLOTURE' THEN
    RAISE EXCEPTION 'REGISTRE: journée clôturée, plus aucune modification' USING ERRCODE = 'P0001';
  END IF;
  IF TG_TABLE_NAME = 'ecarts_rapprochement' THEN
    IF TG_OP = 'DELETE' AND OLD.justification IS NOT NULL THEN
      RAISE EXCEPTION 'REGISTRE: un écart justifié ne se supprime pas' USING ERRCODE = 'P0001';
    END IF;
    IF TG_OP = 'UPDATE' THEN
      IF OLD.justification IS NOT NULL THEN
        RAISE EXCEPTION 'REGISTRE: une justification ne se modifie pas' USING ERRCODE = 'P0001';
      END IF;
      IF (NEW.rapprochement_id, NEW.operateur, NEW.type_ecart, NEW.operation_id, NEW.ref_operateur, NEW.montant_plateforme, NEW.montant_operateur, NEW.detail)
         IS DISTINCT FROM
         (OLD.rapprochement_id, OLD.operateur, OLD.type_ecart, OLD.operation_id, OLD.ref_operateur, OLD.montant_plateforme, OLD.montant_operateur, OLD.detail) THEN
        RAISE EXCEPTION 'REGISTRE: seul l''ajout d''une justification est permis' USING ERRCODE = 'P0001';
      END IF;
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'REGISTRE: une ligne de relevé ne se modifie pas (réimporter le relevé)' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER lignes_releve_protection BEFORE INSERT OR UPDATE OR DELETE ON lignes_releve
  FOR EACH ROW EXECUTE FUNCTION proteger_detail_rapprochement();
CREATE TRIGGER ecarts_rapprochement_protection BEFORE INSERT OR UPDATE OR DELETE ON ecarts_rapprochement
  FOR EACH ROW EXECUTE FUNCTION proteger_detail_rapprochement();
