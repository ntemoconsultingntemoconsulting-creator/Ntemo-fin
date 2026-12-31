import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AuthProvider } from './auth/AuthProvider';
import { RequireEspace } from './auth/RequireEspace';
import { MENUS } from './layouts/navigation';
import { EspaceLayout } from './layouts/EspaceLayout';
import { ESPACES, type Espace } from './auth/roles';
import { ConnexionPage } from './pages/ConnexionPage';
import { AccesRefusePage } from './pages/AccesRefusePage';
import { RedirectionAccueil } from './pages/RedirectionAccueil';
import { ModuleAVenir } from './pages/ModuleAVenir';
import { JournalAuditPage } from './pages/commun/JournalAuditPage';
import { PersonnelPage } from './pages/admin/PersonnelPage';
import { EmfModule } from './pages/admin/emf/EmfModule';
import { OffresModule } from './pages/admin/offres/OffresModule';
import { ContenusModule } from './pages/admin/contenus/ContenusModule';
import { ClientsModule } from './pages/emf/clients/ClientsModule';
import { ReclamationsModule } from './pages/admin/reclamations/ReclamationsModule';
import { ReclamationsEmf } from './pages/emf/reclamations/ReclamationsEmf';
import { GroupesModule } from './pages/emf/groupes/GroupesModule';
import { ValidationsModule } from './pages/emf/validations/ValidationsModule';
import { ConformiteModule } from './pages/emf/conformite/ConformiteModule';
import { UtilisateursModule } from './pages/admin/utilisateurs/UtilisateursModule';
import { AmbassadeursModule } from './pages/admin/commercial/AmbassadeursModule';
import { ListesModule } from './pages/admin/conformite/ListesModule';
import { TableauDeBordNtemo } from './pages/admin/tableau/TableauDeBordNtemo';
import { TableauDeBordEmf } from './pages/emf/tableau/TableauDeBordEmf';
import { AccueilAudit } from './pages/audit/AccueilAudit';
import { SupervisionModule } from './pages/admin/operations/SupervisionModule';
import { ComptesModule } from './pages/emf/comptes/ComptesModule';
import { RapprochementModule } from './pages/emf/rapprochement/RapprochementModule';
import { FacturationModule } from './pages/admin/facturation/FacturationModule';
import { RelevesCommissionsModule } from './pages/emf/commissions/RelevesCommissionsModule';
import { RapportsAudit } from './pages/audit/RapportsAudit';
import { RegistreAuditModule } from './pages/audit/RegistreAuditModule';
import type { ReactElement, ReactNode } from 'react';
import { useAuth } from './auth/AuthProvider';
import { aUnRole, type Role } from './auth/roles';

/** Un module n'est accessible que si le rôle de la personne l'autorise, comme dans le menu. */
function RequireRolesModule({ roles, children }: { roles?: readonly Role[]; children: ReactNode }) {
  const { session } = useAuth();
  if (roles && session && !aUnRole(session.roles, roles)) {
    return (
      <section>
        <p className="alerte alerte-erreur" role="alert">
          Accès réservé : votre rôle ne donne pas accès à ce module.
        </p>
      </section>
    );
  }
  return <>{children}</>;
}

/** Modules déjà construits, par espace et par chemin. Les autres affichent leur étape du plan. */
const MODULES: Partial<Record<Espace, Record<string, ReactElement>>> = {
  admin: {
    emf: <EmfModule />,
    offres: <OffresModule />,
    contenus: <ContenusModule />,
    operations: <SupervisionModule />,
    reclamations: <ReclamationsModule />,
    facturation: <FacturationModule />,
    commercial: <AmbassadeursModule />,
    utilisateurs: <UtilisateursModule />,
    listes: <ListesModule />,
    personnel: <PersonnelPage />,
    journal: <JournalAuditPage />,
  },
  emf: {
    clients: <ClientsModule />,
    comptes: <ComptesModule />,
    rapprochement: <RapprochementModule />,
    reclamations: <ReclamationsEmf />,
    groupes: <GroupesModule />,
    validations: <ValidationsModule />,
    conformite: <ConformiteModule />,
    commissions: <RelevesCommissionsModule />,
  },
  audit: {
    registre: <RegistreAuditModule />,
    journal: <JournalAuditPage />,
    rapports: <RapportsAudit />,
  },
};

/** Routes d'un espace. */
function routesEspace(espace: Espace) {
  return (
    <Route
      key={espace}
      path={ESPACES[espace].chemin}
      element={
        <RequireEspace espace={espace}>
          <EspaceLayout espace={espace} />
        </RequireEspace>
      }
    >
      <Route index element={espace === 'admin' ? <TableauDeBordNtemo /> : espace === 'emf' ? <TableauDeBordEmf /> : <AccueilAudit />} />
      {MENUS[espace]
        .filter((e) => e.chemin !== '')
        .map((e) => (
          <Route
            key={e.chemin}
            path={`${e.chemin}/*`}
            element={<RequireRolesModule roles={e.roles}>{MODULES[espace]?.[e.chemin] ?? <ModuleAVenir espace={espace} />}</RequireRolesModule>}
          />
        ))}
      <Route path="*" element={<Navigate to={ESPACES[espace].chemin} replace />} />
    </Route>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<RedirectionAccueil />} />
          <Route path="/connexion" element={<ConnexionPage />} />
          <Route path="/acces-refuse" element={<AccesRefusePage />} />
          {(['admin', 'emf', 'audit'] as const).map(routesEspace)}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
