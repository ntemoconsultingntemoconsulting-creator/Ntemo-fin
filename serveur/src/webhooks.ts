/**
 * Traitement des webhooks HTTP signés envoyés par MTN MoMo et Airtel Money [RG-02, SFD-01, SFD-02].
 * Module pur (sans Firebase), testable directement contre PostgreSQL.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Pool } from './base.ts';
import { traiterConfirmation, type Operateur, type ResultatConfirmation } from './registre.ts';

export type StatutWebhook = ResultatConfirmation | 'EN_COURS';

export interface ConfirmationExtraite {
  operationId: string;
  refExterne: string;
  statut: 'SUCCES' | 'ECHEC' | 'EN_COURS';
  montant: number;
  motif?: string;
}

export interface ResultatWebhookHttp {
  codeHttp: number;
  resultat: StatutWebhook | 'PAYLOAD_INVALIDE' | 'CONFIGURATION_MANQUANTE';
  message?: string;
}

function objet(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function texteNonVide(v: unknown, max = 128): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s.length > 0 && s.length <= max ? s : null;
}

function montantEntierPositif(v: unknown): number | null {
  if (typeof v !== 'number' && typeof v !== 'string') return null;
  const n = typeof v === 'number' ? v : Number(v.trim());
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function motifTexte(v: unknown): string | undefined {
  if (typeof v === 'string') {
    const s = v.trim();
    return s ? s.slice(0, 240) : undefined;
  }
  const o = objet(v);
  if (!o) return undefined;
  const msg = texteNonVide(o.message, 200) ?? texteNonVide(o.code, 80);
  return msg ?? undefined;
}

/**
 * Vérifie la signature HMAC-SHA256 d'un corps brut de requête HTTP.
 * Accepte les signatures en hexadécimal (64 car.) ou en base64, avec préfixe optionnel `sha256=`.
 */
export function verifierSignatureHmac(corpsBrut: Buffer, signatureRecue: string | undefined, secret: string): boolean {
  if (!secret || !signatureRecue) return false;
  const propre = signatureRecue.trim().replace(/^sha256=/i, '');
  if (!propre) return false;

  const attendu = createHmac('sha256', secret).update(corpsBrut).digest();
  let recu: Buffer | null = null;
  if (/^[0-9a-fA-F]{64}$/.test(propre)) {
    recu = Buffer.from(propre, 'hex');
  } else if (/^[A-Za-z0-9+/=]{43,48}$/.test(propre)) {
    const buf = Buffer.from(propre, 'base64');
    if (buf.length === attendu.length) recu = buf;
  }
  if (!recu || recu.length !== attendu.length) return false;
  return timingSafeEqual(attendu, recu);
}

/** Signe un corps brut en HMAC-SHA256 hexadécimal (utile pour les tests et simulations). */
export function signerCorpsHmac(corpsBrut: Buffer | string, secret: string): string {
  return createHmac('sha256', secret).update(corpsBrut).digest('hex');
}

/** Extrait la signature depuis les en-têtes HTTP selon l'opérateur. */
export function signatureDepuisEntetes(
  headers: Record<string, string | string[] | undefined>,
  operateur: Operateur,
): string | undefined {
  const cles =
    operateur === 'MTN'
      ? ['x-mtn-signature', 'x-callback-signature', 'x-signature']
      : ['x-airtel-signature', 'x-callback-signature', 'x-signature'];
  for (const k of cles) {
    const v = headers[k] ?? headers[k.toLowerCase()];
    const s = Array.isArray(v) ? v[0] : v;
    if (typeof s === 'string' && s.trim()) return s.trim();
  }
  return undefined;
}

/** Normalise une notification MTN MoMo (Collections / Disbursements). */
export function extraireConfirmationMtn(corps: unknown): ConfirmationExtraite | null {
  const d = objet(corps);
  if (!d) return null;
  const operationId = texteNonVide(d.externalId);
  const refExterne = texteNonVide(d.financialTransactionId) ?? texteNonVide(d.referenceId);
  const montant = montantEntierPositif(d.amount);
  const brutStatut = texteNonVide(d.status, 32)?.toUpperCase();
  if (!operationId || !refExterne || montant === null || !brutStatut) return null;

  let statut: ConfirmationExtraite['statut'];
  if (brutStatut === 'SUCCESSFUL') statut = 'SUCCES';
  else if (brutStatut === 'PENDING') statut = 'EN_COURS';
  else if (['FAILED', 'REJECTED', 'EXPIRED'].includes(brutStatut)) statut = 'ECHEC';
  else return null;

  return { operationId, refExterne, statut, montant, motif: motifTexte(d.reason) };
}

/** Normalise une notification Airtel Money (Open API Africa). */
export function extraireConfirmationAirtel(corps: unknown): ConfirmationExtraite | null {
  const d = objet(corps);
  if (!d) return null;
  const tx = objet(d.transaction) ?? d;
  const operationId = texteNonVide(tx.id);
  const refExterne = texteNonVide(tx.airtel_money_id) ?? texteNonVide(tx.reference_id) ?? operationId;
  const montant = montantEntierPositif(tx.amount);
  const brutStatut = (texteNonVide(tx.status_code, 32) ?? texteNonVide(tx.status, 32))?.toUpperCase();
  if (!operationId || !refExterne || montant === null || !brutStatut) return null;

  let statut: ConfirmationExtraite['statut'];
  if (['TS', 'SUCCESS', 'SUCCESSFUL'].includes(brutStatut)) statut = 'SUCCES';
  else if (['TIP', 'PENDING'].includes(brutStatut)) statut = 'EN_COURS';
  else if (['TF', 'FAIL', 'FAILED'].includes(brutStatut)) statut = 'ECHEC';
  else return null;

  return { operationId, refExterne, statut, montant, motif: motifTexte(tx.message) };
}

function codeHttpPour(resultat: ResultatConfirmation): number {
  switch (resultat) {
    case 'SIGNATURE_INVALIDE':
      return 401;
    case 'OPERATION_INCONNUE':
      return 404;
    case 'OPERATEUR_INCOHERENT':
    case 'MONTANT_DIFFERENT':
      return 409;
    default:
      return 200;
  }
}

/**
 * Vérifie le secret, parse le message de l'opérateur, vérifie la signature HMAC et appelle
 * `traiterConfirmation`. Si `CREDITE` (ou reprise idempotente d'un succès), exécute `apresCredit`.
 */
export async function traiterWebhookOperateur(
  pool: Pool,
  p: {
    operateur: Operateur;
    corpsBrut: Buffer;
    corps: unknown;
    signatureRecue: string | undefined;
    secret: string | undefined;
    apresCredit?: (info: { operationId: string; refExterne: string }) => Promise<void>;
  },
): Promise<ResultatWebhookHttp> {
  const secret = p.secret?.trim();
  if (!secret) {
    return {
      codeHttp: 503,
      resultat: 'CONFIGURATION_MANQUANTE',
      message: `Secret webhook ${p.operateur} non configuré.`,
    };
  }

  const extraite = p.operateur === 'MTN' ? extraireConfirmationMtn(p.corps) : extraireConfirmationAirtel(p.corps);
  const signatureValide = verifierSignatureHmac(p.corpsBrut, p.signatureRecue, secret);

  if (!extraite) {
    return {
      codeHttp: signatureValide ? 400 : 401,
      resultat: signatureValide ? 'PAYLOAD_INVALIDE' : 'SIGNATURE_INVALIDE',
      message: signatureValide ? 'Corps de confirmation invalide ou incomplet.' : 'Signature absente ou invalide.',
    };
  }

  if (extraite.statut === 'EN_COURS') {
    if (!signatureValide) {
      await traiterConfirmation(pool, {
        operateur: p.operateur,
        refExterne: extraite.refExterne,
        operationId: extraite.operationId,
        statut: 'ECHEC',
        montant: extraite.montant,
        signatureValide: false,
        payload: p.corps,
        motif: 'Signature invalide sur statut intermédiaire',
      });
      return { codeHttp: 401, resultat: 'SIGNATURE_INVALIDE' };
    }
    return { codeHttp: 202, resultat: 'EN_COURS' };
  }

  const resultat = await traiterConfirmation(pool, {
    operateur: p.operateur,
    refExterne: extraite.refExterne,
    operationId: extraite.operationId,
    statut: extraite.statut,
    montant: extraite.montant,
    signatureValide,
    payload: p.corps,
    motif: extraite.motif,
  });

  if (p.apresCredit && (resultat === 'CREDITE' || (resultat === 'DEJA_TRAITE' && extraite.statut === 'SUCCES'))) {
    await p.apresCredit({ operationId: extraite.operationId, refExterne: extraite.refExterne });
  }

  return { codeHttp: codeHttpPour(resultat), resultat };
}

