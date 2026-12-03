/**
 * Refuse de lancer un parcours si le site visé n'est pas en mode émulateur : sans cela, il agirait
 * sur le vrai projet Firebase (un « npm run dev » ordinaire occupe souvent le port 5173).
 */
export async function exigerEmulateurs(base) {
  let source = '';
  try {
    const r = await fetch(`${base}/src/firebase/config.ts`);
    if (r.ok) source = await r.text();
  } catch {
    // site arrêté : traité comme un site non vérifié
  }
  if (!/["']?VITE_EMULATEURS["']?\s*:\s*["']true["']/.test(source)) {
    console.error(`✘ ${base} n’est pas un site en mode émulateur : parcours annulé, rien n’a été envoyé.`);
    console.error('  Lancez « npm run dev:emulateurs » (dans web/) et, s’il n’est pas sur le port 5173, précisez BASE_URL=http://localhost:PORT.');
    process.exit(2);
  }
}
