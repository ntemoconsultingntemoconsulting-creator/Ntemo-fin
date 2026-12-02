import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router';
import { FirebaseError } from 'firebase/app';
import { useAuth } from '../auth/AuthProvider';
import { isConfigured } from '../firebase/config';
import { Logo } from '../components/Logo';
import { EcranChargement } from '../components/EcranChargement';
import { UiIcon } from '../components/UiIcon';

function messageErreur(e: unknown): string {
  if (e instanceof FirebaseError) {
    switch (e.code) {
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
      case 'auth/invalid-email':
        return 'Adresse e-mail ou mot de passe incorrect.';
      case 'auth/too-many-requests':
        return 'Trop de tentatives. Le compte est temporairement bloqué, réessayez plus tard.';
      case 'auth/user-disabled':
        return 'Ce compte a été désactivé.';
      case 'auth/network-request-failed':
        return 'Connexion réseau impossible. Vérifiez votre connexion Internet.';
    }
  }
  return 'Une erreur est survenue. Réessayez.';
}

export function ConnexionPage() {
  const { chargement, session, refus, connexion, reinitialiserMotDePasse } = useAuth();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [voirMotDePasse, setVoirMotDePasse] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  if (chargement && !envoi) return <EcranChargement />;
  if (session) {
    const depuis = (location.state as { depuis?: string } | null)?.depuis;
    return <Navigate to={depuis ?? '/'} replace />;
  }
  if (refus) return <Navigate to="/acces-refuse" replace />;

  async function soumettre(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    setInfo(null);
    setEnvoi(true);
    try {
      await connexion(email, motDePasse);
    } catch (err) {
      setErreur(messageErreur(err));
    } finally {
      setEnvoi(false);
    }
  }

  async function motDePasseOublie() {
    setErreur(null);
    setInfo(null);
    if (!email.trim()) {
      setErreur('Saisissez d’abord votre adresse e-mail.');
      return;
    }
    try {
      await reinitialiserMotDePasse(email);
    } catch {
      // Même message dans tous les cas : on ne révèle pas si l'adresse existe.
    }
    setInfo('Si un compte existe pour cette adresse, un e-mail de réinitialisation vient d’être envoyé.');
  }

  return (
    <div className="page-connexion">
      <div className="connexion-scene">
        <span className="connexion-forme connexion-forme-haut" aria-hidden="true" />
        <span className="connexion-forme connexion-forme-bas" aria-hidden="true" />
        <span className="connexion-forme connexion-forme-vert" aria-hidden="true" />

        <form className="connexion-carte" onSubmit={soumettre} noValidate>
          <div className="connexion-carte-entete">
            <Logo taille="grand" />
            <h1>Connexion</h1>
            <p className="sous-titre">
              Espace réservé au personnel NTÊMO, aux EMF et aux auditeurs.
            </p>
          </div>

          {!isConfigured && <p className="alerte alerte-avertissement">Firebase n’est pas configuré (fichier web/.env).</p>}
          {erreur && <p className="alerte alerte-erreur" role="alert">{erreur}</p>}
          {info && <p className="alerte alerte-info" role="status">{info}</p>}

          <div className="connexion-champs">
            <div className="champ-icone">
              <UiIcon nom="mail" taille={17} />
              <input
                id="connexion-email"
                type="email"
                aria-label="Adresse e-mail"
                autoComplete="username"
                placeholder="Adresse e-mail"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="champ-icone champ-icone-action">
              <UiIcon nom="lock" taille={17} />
              <input
                id="connexion-mdp"
                type={voirMotDePasse ? 'text' : 'password'}
                aria-label="Mot de passe"
                autoComplete="current-password"
                placeholder="Mot de passe"
                required
                value={motDePasse}
                onChange={(e) => setMotDePasse(e.target.value)}
              />
              <button
                type="button"
                className="btn-oeil"
                aria-label={voirMotDePasse ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                title={voirMotDePasse ? 'Masquer' : 'Afficher'}
                onClick={() => setVoirMotDePasse((v) => !v)}
              >
                <UiIcon nom={voirMotDePasse ? 'eye-off' : 'eye'} taille={17} />
              </button>
            </div>

            <div className="connexion-oubli">
              <button type="button" className="btn-lien btn-lien-discret" onClick={motDePasseOublie}>
                Mot de passe oublié ?
              </button>
            </div>
          </div>

          <button type="submit" className="btn btn-connexion" disabled={envoi || !email || !motDePasse}>
            {envoi ? 'Connexion…' : 'Se connecter'}
          </button>

          <p className="connexion-note">Épargnez · Protégez · Réalisez</p>
        </form>
      </div>
    </div>
  );
}
