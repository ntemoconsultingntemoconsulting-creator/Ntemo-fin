import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyserPiece,
  contientMrz,
  datePresente,
  messageIndisponible,
  nettoyerControlesAppareil,
  numeroPresent,
  partDuNom,
  syntheseVerification,
} from '../src/verificationPiece.ts';

// Textes inventés, à la manière de ce que lit la reconnaissance de caractères.
const RECTO = `RÉPUBLIQUE DU CONGO
CARTE NATIONALE D'IDENTITÉ
Nom : MAKOSSO
Prénoms : Awa Grâce
Né(e) le : 12/03/1990 à Brazzaville
Sexe : F
N° 123 456 789`;

const VERSO = `Date de délivrance 04.05.2022
Autorité : Direction générale
IDCOG1234567890<<<<<<<<<<<<<<<
9003124F3205041COG<<<<<<<<<<<6
MAKOSSO<<AWA<GRACE<<<<<<<<<<<<`;

const PAYSAGE = `Bienvenue
Plage de Pointe-Noire
Soleil`;

test('mots de pièce, MRZ, numéro et nom sont retrouvés malgré accents et séparateurs', () => {
  assert.equal(contientMrz(VERSO), true);
  assert.equal(contientMrz(RECTO), false);
  assert.equal(numeroPresent(RECTO, '123456789'), true);
  assert.equal(numeroPresent(RECTO, '123-456-789'), true);
  // Confusions de lecture O/0 et I/1 tolérées.
  assert.equal(numeroPresent('N° I23 456 789', '123456789'), true);
  assert.equal(numeroPresent(RECTO, '987654'), false);
  assert.equal(numeroPresent(RECTO, '12'), false, 'trop court pour conclure');
  assert.equal(partDuNom(RECTO, 'Makosso'), 1);
  assert.equal(partDuNom(RECTO, 'Awa Grace Moukala'), 2 / 3);
  assert.equal(partDuNom(RECTO, 'Ngoma'), 0);
});

test('date de naissance : écrite en clair ou dans la MRZ', () => {
  assert.equal(datePresente(RECTO, '1990-03-12'), true);
  assert.equal(datePresente(VERSO, '1990-03-12'), true, 'MRZ : 900312');
  assert.equal(datePresente(RECTO, '1991-03-12'), false);
  assert.equal(datePresente(RECTO, null), false);
});

test('une pièce est reconnue, un paysage ou une feuille ne l’est pas', () => {
  assert.equal(analyserPiece({ texte: RECTO, visages: 1, recto: true }).reconnue, true);
  // Recto sans visage ni MRZ : pas une pièce (ex. un formulaire imprimé).
  assert.equal(analyserPiece({ texte: RECTO, visages: 0, recto: true }).reconnue, false);
  assert.equal(analyserPiece({ texte: PAYSAGE, visages: 1, recto: true }).reconnue, false);
  assert.equal(analyserPiece({ texte: VERSO, visages: 0, recto: false }).reconnue, true);
  assert.equal(analyserPiece({ texte: PAYSAGE, visages: 0, recto: false }).reconnue, false);
  assert.equal(analyserPiece({ texte: '', visages: 0, recto: false }).reconnue, false);
});

test('synthèse : rien à signaler quand tout concorde', () => {
  const s = syntheseVerification({
    typePiece: 'CNI',
    numero: '123456789',
    nom: 'Makosso',
    prenoms: 'Awa Grâce',
    naissance: '1990-03-12',
    delivrance: '2022-05-04',
    expiration: '2032-05-04',
    recto: { fullTextAnnotation: { text: RECTO }, faceAnnotations: [{ detectionConfidence: 0.9 }] },
    verso: { fullTextAnnotation: { text: VERSO } },
    selfie: { faceAnnotations: [{ detectionConfidence: 0.95, blurredLikelihood: 'VERY_UNLIKELY' }] },
    appareil: { PIECE_RECTO: { reconnue: true, essais: 1 }, SELFIE: { reconnue: true, essais: 1, clignement: true } },
  });
  assert.equal(s.statut, 'FAIT');
  assert.deepEqual(s.alertes, []);
  assert.equal(s.recto?.numero_lu, true);
  // Délivrance écrite en clair au verso, expiration dans la MRZ (320504).
  assert.equal(s.verso?.delivrance_lue, true);
  assert.equal(s.verso?.expiration_lue, true);
  assert.equal(s.selfie?.visages, 1);
  assert.equal(JSON.stringify(s).includes('MAKOSSO'), false, 'le texte lu n’est pas gardé');
});

test('synthèse : pièce d’une autre personne, selfie vide, photo forcée', () => {
  const s = syntheseVerification({
    typePiece: 'CNI',
    numero: '555000111',
    nom: 'Ngoma',
    prenoms: 'Paul',
    naissance: '1985-07-01',
    expiration: '2030-01-01',
    recto: { fullTextAnnotation: { text: RECTO }, faceAnnotations: [{ detectionConfidence: 0.9 }] },
    verso: { textAnnotations: [{ description: PAYSAGE }] },
    selfie: { faceAnnotations: [] },
    appareil: { PIECE_VERSO: { reconnue: false, essais: 3 }, SELFIE: { reconnue: true, essais: 1, clignement: false } },
  });
  assert.deepEqual(s.alertes, [
    'Le verso ne ressemble pas à une pièce d’identité.',
    'Le numéro saisi n’a pas été trouvé sur la pièce.',
    'Le nom saisi n’a pas été trouvé sur la pièce.',
    'Les prénoms saisis n’ont pas été trouvés sur la pièce.',
    'La date de naissance n’a pas été trouvée sur la pièce.',
    'La date d’expiration saisie n’a pas été trouvée sur la pièce.',
    'Aucun visage détecté sur le selfie.',
    'Le téléphone n’a pas reconnu le verso (envoyé après 3 essais).',
    'Selfie pris sans le clignement des yeux demandé.',
  ]);
});

test('contrôles du téléphone : seuls les indicateurs attendus sont gardés', () => {
  assert.deepEqual(nettoyerControlesAppareil(null), {});
  assert.deepEqual(nettoyerControlesAppareil([1, 2]), {});
  assert.deepEqual(
    nettoyerControlesAppareil({
      PIECE_RECTO: { reconnue: true, essais: 2, numero_lu: true, mots: 7, texte: 'MAKOSSO', visage: 'oui' },
      SELFIE: { reconnue: true, essais: 1, visages: 1, clignement: true },
      PIECE_VERSO: { essais: 1 },
      AUTRE: { reconnue: true },
    }),
    {
      PIECE_RECTO: { reconnue: true, essais: 2, numero_lu: true },
      SELFIE: { reconnue: true, essais: 1, visages: 1, clignement: true },
    },
  );
  assert.deepEqual(nettoyerControlesAppareil({ SELFIE: { reconnue: false, essais: 9999 } }), { SELFIE: { reconnue: false, essais: 1 } });
});

test('Cloud Vision indisponible : message clair pour l’agent', () => {
  assert.match(messageIndisponible(403, 'Cloud Vision API has not been used in project … or it is disabled'), /pas activée/);
  assert.match(messageIndisponible(429, 'quota'), /quota/);
  assert.equal(messageIndisponible(500, 'x'), 'Lecture automatique indisponible pour le moment.');
});
