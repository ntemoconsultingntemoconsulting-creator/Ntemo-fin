// Parcours étape 8 : réclamations (support NTÊMO et EMF).
// Prérequis : émulateurs démarrés, seed-emulateur.mjs puis seed-clients-emulateur.mjs exécutés
// (données fraîches), site lancé avec npm run dev:emulateurs. BASE_URL pour changer l'adresse.
import puppeteer from 'puppeteer-core';
import { exigerEmulateurs } from './garde.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
await exigerEmulateurs(BASE);
const OUT = new URL('./captures/', import.meta.url).pathname;
await import('node:fs/promises').then((fs) => fs.mkdir(OUT, { recursive: true }));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const erreurs = [];
const resultats = [];
const ok = (m) => resultats.push(`✔ ${m}`);
let etape = 0;

async function nouvellePage(l = 1280, h = 900) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: l, height: h });
  page.on('console', (m) => m.type() === 'error' && erreurs.push(`[${page.url()}] ${m.text()}`));
  page.on('pageerror', (e) => erreurs.push(String(e)));
  return page;
}
const capture = async (page, nom) => page.screenshot({ path: `${OUT}p8-${String(++etape).padStart(2, '0')}-${nom}.png`, fullPage: true });
const texte = (page) => page.evaluate(() => document.body.innerText.replace(/[  ]/g, ' '));
async function texteVisible(page, t, timeout = 10000) {
  try {
    await page.waitForFunction((x) => document.body.innerText.replace(/[  ]/g, ' ').includes(x), { timeout }, t);
  } catch (e) {
    await capture(page, 'ECHEC');
    console.log('ÉCHEC, texte attendu :', t, '| alertes :', await page.$$eval('.alerte', (a) => a.map((x) => x.textContent)));
    throw e;
  }
}
async function bouton(page, t, dans = '') {
  const h = await page.waitForSelector(`::-p-xpath(${dans}//button[normalize-space()="${t}"] | ${dans}//a[normalize-space()="${t}"])`);
  await h.evaluate((el) => el.click());
}
async function connexion(page, email) {
  await page.goto(`${BASE}/connexion`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[type=email]');
  await page.type('input[type=email]', email);
  await page.type('input[type=password]', 'demo1234');
  await page.click('button[type=submit]');
  await page.waitForFunction(() => document.body.innerText.includes('Bonjour'), { timeout: 15000 });
}
async function ouvrir(page, chemin, attendu) {
  await page.goto(`${BASE}${chemin}`, { waitUntil: 'domcontentloaded' });
  await texteVisible(page, attendu);
  await page.waitForFunction(() => !document.body.innerText.includes('Chargement…'), { timeout: 10000 });
}
const indicateur = (page, libelle) =>
  page.$eval(`::-p-xpath(//*[contains(@class,'indicateur')][span[normalize-space()="${libelle}"]]/strong)`, (e) => e.textContent.replace(/[  ]/g, ' '));

// ================= Support : tableau de bord =================
const s = await nouvellePage();
await connexion(s, 'support@demo.local');
await ouvrir(s, '/admin/reclamations', 'Réclamations');
const ind = {
  enCours: await indicateur(s, 'en cours'),
  retard: await indicateur(s, 'en retard (> 48 h)'),
  escaladees: await indicateur(s, 'escaladées aux EMF'),
  sous48: await indicateur(s, 'traitées sous 48 h'),
  moyen: await indicateur(s, 'délai moyen de traitement'),
};
if (ind.enCours !== '3' || ind.retard !== '1' || ind.escaladees !== '2' || ind.sous48 !== '100 %' || ind.moyen !== '5 h') throw new Error(JSON.stringify(ind));
ok(`indicateurs : ${ind.enCours} en cours, ${ind.retard} en retard, ${ind.escaladees} escaladées, ${ind.sous48} traitées sous 48 h, délai moyen ${ind.moyen}`);
const premiere = await s.$eval('.tableau tbody tr td a strong', (e) => e.textContent);
await texteVisible(s, 'en retard de');
ok(`tri : la réclamation de priorité haute vient en premier (« ${premiere} »), retard signalé`);
await capture(s, 'liste');

// ================= Nouvelle réclamation par téléphone =================
await bouton(s, '+ Nouvelle réclamation');
await texteVisible(s, 'Nouvelle réclamation');
await s.waitForSelector('::-p-xpath(//label[contains(normalize-space(),"Rechercher le client")]/following-sibling::input)');
await bouton(s, 'Enregistrer', "//*[contains(@class,'carte-edition')]");
await texteVisible(s, 'Choisissez le client.');
await s.type('::-p-xpath(//label[contains(normalize-space(),"Rechercher le client")]/following-sibling::input)', '06 777');
await bouton(s, 'Mireille BOUKAKA+242 06 777 88 99 · emf-demo');
await texteVisible(s, 'Changer');
await s.type('::-p-xpath(//label[contains(normalize-space(),"Objet")]/following-sibling::input)', 'Demande de complément incomprise');
await s.type('#description-reclamation', 'On me demande de corriger ma date de naissance mais elle est juste. Que dois-je faire ?');
await s.select('::-p-xpath(//label[normalize-space()="Catégorie"]/following-sibling::select)', 'COMPTE_KYC');
await bouton(s, 'Enregistrer', "//*[contains(@class,'carte-edition')]");
await texteVisible(s, 'Réclamation enregistrée.');
await texteVisible(s, 'Réclamation enregistrée (téléphone).');
ok('nouvelle réclamation : client trouvé par son téléphone, enregistrée avec son premier événement');

// Prise en charge, échanges, escalade
await bouton(s, 'Prendre en charge');
await bouton(s, 'Enregistrer', "//*[contains(@class,'carte-edition')]");
await texteVisible(s, 'Prendre en charge : enregistré.');
await texteVisible(s, 'Sarah SUPPORT');
await s.type('#message-reclamation', 'Bonjour Mireille, nous vérifions votre dossier auprès de votre EMF.');
await bouton(s, 'Envoyer');
await texteVisible(s, 'nous vérifions votre dossier');
await s.$eval('input[name=visibilite][value=EQUIPE]', (e) => e.click());
await s.type('#message-reclamation', 'Note : âge calculé 17 ans par le contrôle automatique, à confirmer.');
await bouton(s, 'Envoyer');
await texteVisible(s, 'Équipe · non visible du client');
await bouton(s, 'Escalader à l’EMF');
await bouton(s, 'Enregistrer', "//*[contains(@class,'carte-edition')]");
await texteVisible(s, '5 caractères minimum.');
await s.type('#texte-action', 'Vérifier la date de naissance sur la pièce et confirmer la demande de complément.');
await bouton(s, 'Enregistrer', "//*[contains(@class,'carte-edition')]");
await texteVisible(s, 'Escaladée à l’EMF');
await texteVisible(s, 'Votre réclamation a été transmise à votre établissement');
ok('prise en charge, réponse au client, note interne, escalade (motif obligatoire) ; le client est informé sans voir le motif');
const urlMireille = s.url();
await capture(s, 'detail-escaladee');

// ================= EMF Démo =================
const g = await nouvellePage();
await connexion(g, 'gestionnaire@demo.local');
await ouvrir(g, '/emf/reclamations', 'Réclamations escaladées');
await texteVisible(g, '2 réclamation(s) attendent votre réponse.');
const vues = await texte(g);
if (vues.includes('Dépôt en double') || vues.includes('Retrait débité')) throw new Error('l’EMF voit une réclamation qui ne le concerne pas ou non escaladée');
ok('EMF Démo : voit ses 2 réclamations escaladées, ni celle de l’autre EMF ni celle qui n’est pas escaladée');
await g.click('::-p-xpath(//a[.//strong[normalize-space()="Demande de complément incomprise"]])');
await texteVisible(g, 'Demande du support');
await texteVisible(g, 'Note : âge calculé 17 ans');
await g.type('#reponse-emf', 'Vérifié : la pièce indique bien 2009, la cliente est mineure. Le complément est maintenu.');
await bouton(g, 'Répondre et renvoyer au support');
await texteVisible(g, 'Réponse envoyée : la réclamation est renvoyée au support.');
ok('EMF : voit les notes d’équipe, répond ; la réclamation repart au support');
await capture(g, 'emf-detail');

// ================= Autre EMF =================
const a = await nouvellePage();
await connexion(a, 'gestionnaire-autre@demo.local');
await ouvrir(a, '/emf/reclamations', 'Réclamations escaladées');
await texteVisible(a, 'Dépôt en double');
const vuesAutre = await texte(a);
ok(`autre EMF : voit seulement sa réclamation (${vuesAutre.includes('Mireille') || vuesAutre.includes('MOUKALA') ? 'FUITE !' : 'aucune réclamation d’EMF Démo'})`);
await a.goto(urlMireille.replace('/admin/reclamations/', '/emf/reclamations/'), { waitUntil: 'domcontentloaded' });
await texteVisible(a, 'Réclamation introuvable ou inaccessible.');
ok('autre EMF : la réclamation d’EMF Démo est inaccessible par son adresse');

// ================= Support : résolution et clôture =================
await s.goto(urlMireille, { waitUntil: 'domcontentloaded' });
await texteVisible(s, 'Réponse de l’EMF');
await texteVisible(s, 'En cours');
await bouton(s, 'Résoudre');
await s.waitForSelector('#texte-action');
await s.type('#texte-action', 'Votre pièce indique une naissance en 2009 : l’ouverture d’un compte nécessite d’être majeur. Vous pourrez renouveler votre demande à vos 18 ans.');
await bouton(s, 'Enregistrer', "//*[contains(@class,'carte-edition')]");
await texteVisible(s, 'Résoudre : enregistré.');
await bouton(s, 'Clôturer');
await bouton(s, 'Enregistrer', "//*[contains(@class,'carte-edition')]");
await texteVisible(s, 'Réclamation clôturée : elle ne peut plus évoluer.');
const redaction = await s.$('#message-reclamation');
await texteVisible(s, 'traitée en');
ok(`résolution motivée puis clôture : plus d’action ni de message possible (${redaction ? 'zone de message PRÉSENTE' : 'zone de message absente'})`);
await capture(s, 'cloturee');

// ================= Téléphone =================
const m = await nouvellePage(390, 844);
await connexion(m, 'support@demo.local');
await ouvrir(m, '/admin/reclamations', 'Réclamations');
const d1 = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
await m.goto(urlMireille, { waitUntil: 'domcontentloaded' });
await texteVisible(m, 'Historique');
const d2 = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
await capture(m, 'mobile');
ok(`téléphone : ${d1 || d2 ? 'DÉBORDEMENT horizontal' : 'pas de défilement horizontal'}`);

await browser.close();
console.log(resultats.join('\n'));
console.log(erreurs.length ? `\nErreurs console :\n${[...new Set(erreurs)].join('\n')}` : '\nAucune erreur console.');
