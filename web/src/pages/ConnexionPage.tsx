import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router';
import { FirebaseError } from 'firebase/app';
import { useAuth } from '../auth/AuthProvider';
import { isConfigured } from '../firebase/config';
import { Logo } from '../components/Logo';
import { EcranChargement } from '../components/EcranChargement';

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
      <form className="carte carte-connexion" onSubmit={soumettre} noValidate>
        <Logo taille="grand" />
        <p className="slogan">Épargnez · Protégez · Réalisez</p>
        <h1>Espace d’administration</h1>
        <p className="sous-titre">Réservé au personnel NTÊMO, aux EMF partenaires et aux auditeurs.</p>

        {!isConfigured && <p className="alerte alerte-avertissement">Firebase n’est pas configuré (fichier web/.env).</p>}
        {erreur && <p className="alerte alerte-erreur" role="alert">{erreur}</p>}
        {info && <p className="alerte alerte-info" role="status">{info}</p>}

        <label>
          Adresse e-mail
          <input
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          Mot de passe
          <input
            type="password"
            autoComplete="current-password"
            required
            value={motDePasse}
            onChange={(e) => setMotDePasse(e.target.value)}
          />
        </label>

        <button type="submit" className="btn btn-primaire" disabled={envoi || !email || !motDePasse}>
          {envoi ? 'Connexion…' : 'Se connecter'}
        </button>
        <button type="button" className="btn-lien" onClick={motDePasseOublie}>
          Mot de passe oublié ?
        </button>
      </form>
    </div>
  );
}
