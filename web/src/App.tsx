import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AuthProvider } from './auth/AuthProvider';
import { RequireEspace } from './auth/RequireEspace';
import { MENUS } from './layouts/navigation';
import { EspaceLayout } from './layouts/EspaceLayout';
import { ESPACES, type Espace } from './auth/roles';
import { ConnexionPage } from './pages/ConnexionPage';
import { AccesRefusePage } from './pages/AccesRefusePage';
import { RedirectionAccueil } from './pages/RedirectionAccueil';
import { AccueilEspace } from './pages/AccueilEspace';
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
import type { ReactElement } from 'react';

/** Modules déjà construits, par espace et par chemin. Les autres affichent leur étape du plan. */
const MODULES: Partial<Record<Espace, Record<string, ReactElement>>> = {
  admin: {
    emf: <EmfModule />,
    offres: <OffresModule />,
    contenus: <ContenusModule />,
    reclamations: <ReclamationsModule />,
    personnel: <PersonnelPage />,
    journal: <JournalAuditPage />,
  },
  emf: {
    clients: <ClientsModule />,
    reclamations: <ReclamationsEmf />,
    groupes: <GroupesModule />,
    validations: <ValidationsModule />,
  },
  audit: {
    journal: <JournalAuditPage />,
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
      <Route index element={<AccueilEspace espace={espace} />} />
      {MENUS[espace]
        .filter((e) => e.chemin !== '')
        .map((e) => (
          <Route
            key={e.chemin}
            path={`${e.chemin}/*`}
            element={MODULES[espace]?.[e.chemin] ?? <ModuleAVenir espace={espace} />}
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
