-- Tontines [TON-01..09] : ce que chaque opération du registre représente dans le cycle d'une tontine
-- (quel tour, quel membre). La tontine elle-même (membres, ordre, règles) est dans Firestore
-- (tontines/{id}) ; l'argent est ici. Les paiements affichés aux membres et à l'EMF
-- (tontines/{id}/paiements) sont recopiés depuis cette table : elle fait foi.

CREATE TABLE tontine_paiements (
  operation_id uuid PRIMARY KEY REFERENCES operations (id),
  tontine_id   text NOT NULL CHECK (length(tontine_id) BETWEEN 4 AND 60),
  type         text NOT NULL CHECK (type IN ('GARANTIE_DEPOT', 'COTISATION', 'GARANTIE_MOBILISEE', 'VERSEMENT_TOUR',
                                             'RESTITUTION_GARANTIE', 'PENALITE')),
  tour         integer CHECK (tour IS NULL OR tour BETWEEN 1 AND 60),
  membre_uid   text NOT NULL,
  -- Montant vu par les membres : pour un versement de tour, le net reçu (cagnotte moins commission).
  montant      bigint NOT NULL CHECK (montant > 0),
  cree_le      timestamptz NOT NULL DEFAULT now(),
  CHECK ((type IN ('COTISATION', 'GARANTIE_MOBILISEE', 'VERSEMENT_TOUR')) = (tour IS NOT NULL))
);
CREATE INDEX tontine_paiements_tontine ON tontine_paiements (tontine_id, cree_le);
-- Une seule cotisation par membre et par tour, un seul versement par tour.
CREATE UNIQUE INDEX tontine_paiements_cotisation_unique ON tontine_paiements (tontine_id, tour, membre_uid)
  WHERE type IN ('COTISATION', 'GARANTIE_MOBILISEE');
CREATE UNIQUE INDEX tontine_paiements_versement_unique ON tontine_paiements (tontine_id, tour) WHERE type = 'VERSEMENT_TOUR';

CREATE FUNCTION proteger_tontine_paiement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'REGISTRE: un paiement de tontine ne se modifie ni ne se supprime' USING ERRCODE = 'P0001';
END $$;

CREATE TRIGGER tontine_paiements_ajout_seul BEFORE UPDATE OR DELETE ON tontine_paiements
  FOR EACH ROW EXECUTE FUNCTION proteger_tontine_paiement();
