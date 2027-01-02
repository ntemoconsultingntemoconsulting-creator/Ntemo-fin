import 'package:flutter/material.dart';

import '../core/app_icones.dart';
import '../core/app_theme.dart';
import '../core/preferences_app.dart';
import '../core/widgets/mouvement.dart';
import '../screens/argent/historique_screen.dart';
import '../screens/argent/releves_screen.dart';
import '../screens/collectes/contribuer_screen.dart';
import '../screens/collectes/nouvelle_collecte_screen.dart';
import '../screens/identity/identity_screen.dart';
import '../screens/notifications/notifications_screen.dart';
import '../screens/profil/preferences_screen.dart';
import '../screens/savings/save_screen.dart';
import '../screens/security/security_screen.dart';
import '../screens/support/centre_aide_screen.dart';
import '../screens/support/support_screen.dart';
import '../screens/tontines/nouvelle_tontine_screen.dart';
import '../screens/tontines/rejoindre_tontine_screen.dart';
import '../screens/vaults/montant_coffre_screen.dart';
import '../screens/vaults/nouveau_coffre_screen.dart';
import '../screens/withdrawals/withdraw_screen.dart';
import '../services/argent_client.dart';
import '../services/session.dart';
import '../services/tontines_suivi.dart';

/// Une option d'un module du menu.
class _Option {
  final IconData icone;
  final String libelle;
  final VoidCallback onTap;
  final bool active;
  const _Option(this.icone, this.libelle, this.onTap, {this.active = false});
}

/// Un module du menu : il se déplie pour montrer ses options.
class _Module {
  final String cle;
  final IconData icone;
  final List<Color> couleurs;
  final String titre;
  final String resume;
  final List<_Option> options;
  const _Module(this.cle, this.icone, this.couleurs, this.titre, this.resume, this.options);
}

/// Menu du client (bouton hamburger de l'accueil) : la carte du profil en haut, puis chaque module
/// en section dépliante (une ouverte à la fois) qui montre ses options.
class MenuClient extends StatefulWidget {
  final List<(IconData, IconData, String)> onglets;
  final int ongletActif;
  final VoidCallback fermer;
  final ValueChanged<int> choisirOnglet;
  final ValueChanged<Widget> ouvrir;

  const MenuClient({
    super.key,
    required this.onglets,
    required this.ongletActif,
    required this.fermer,
    required this.choisirOnglet,
    required this.ouvrir,
  });

  @override
  State<MenuClient> createState() => _MenuClientState();
}

class _MenuClientState extends State<MenuClient> {
  /// Module déplié : d'office celui de l'onglet ouvert.
  late String? _ouvert = switch (widget.ongletActif) {
    1 => 'coffres',
    2 => 'tontines',
    3 => 'collectes',
    4 => 'compte',
    _ => null,
  };

  List<_Module> _modules(BuildContext context) {
    final ouvertCompte = ArgentPortee.maybeOf(context)?.compte?.ouvert == true;
    final verifie = (SessionClient.maybeOf(context)?.fiche.niveauKyc ?? 0) >= 2;
    final peutCreerTontine = TontinesPortee.maybeOf(context)?.donnees?.peutCreer == true;
    final actif = widget.ongletActif;
    _Option onglet(IconData icone, String libelle, int index) =>
        _Option(icone, libelle, () => widget.choisirOnglet(index), active: actif == index);
    _Option page(IconData icone, String libelle, Widget ecran) => _Option(icone, libelle, () => widget.ouvrir(ecran));
    final sombre = Theme.of(context).brightness == Brightness.dark;
    return [
      _Module('argent', AppIcones.portefeuille, const [Color(0xFF4F86F7), AppColors.blue], context.tr('Mon argent', 'My money'),
          context.tr('Déposer, retirer, historique', 'Deposit, withdraw, history'), [
        page(AppIcones.depot, context.tr('Déposer', 'Deposit'), const SaveScreen()),
        page(AppIcones.retrait, context.tr('Retirer', 'Withdraw'), const WithdrawScreen()),
        page(AppIcones.epargner, context.tr('Épargner', 'Save'), const EpargnerScreen()),
        page(AppIcones.historique, context.tr('Historique des opérations', 'Transaction history'), const HistoriqueScreen()),
        page(AppIcones.releve, context.tr('Relevés de compte', 'Account statements'), const RelevesScreen()),
      ]),
      _Module('coffres', AppIcones.coffre, const [Color(0xFFF29A3C), Color(0xFFC2471B)], context.tr('Coffres', 'Vaults'),
          context.tr('Épargne par projet', 'Savings by goal'), [
        onglet(AppIcones.coffre, context.tr('Mes coffres', 'My vaults'), 1),
        if (ouvertCompte) page(AppIcones.ajouter, context.tr('Nouveau coffre', 'New vault'), const NouveauCoffreScreen()),
      ]),
      _Module('tontines', AppIcones.tontine, const [Color(0xFF2E9A4A), Color(0xFF0B5A2B)], 'Tontines',
          context.tr('Cotiser ensemble', 'Save together'), [
        onglet(AppIcones.tontine, context.tr('Mes tontines', 'My tontines'), 2),
        if (peutCreerTontine) page(AppIcones.ajouter, context.tr('Créer une tontine', 'Create a tontine'), const NouvelleTontineScreen()),
        page(AppIcones.cle, context.tr('Rejoindre avec un code', 'Join with a code'), const RejoindreTontineScreen()),
      ]),
      _Module('collectes', AppIcones.collecte, const [Color(0xFFEE6B7E), Color(0xFFA8327E)], context.tr('Collectes', 'Fundraisers'),
          context.tr('Mariage, deuil, projet…', 'Wedding, funeral, project…'), [
        onglet(AppIcones.collecte, context.tr('Mes collectes', 'My fundraisers'), 3),
        if (verifie) page(AppIcones.ajouter, context.tr('Créer une collecte', 'Start a fundraiser'), const NouvelleCollecteScreen()),
        page(AppIcones.cle, context.tr('Contribuer avec un code', 'Contribute with a code'), const ContribuerScreen()),
      ]),
      _Module('compte', AppIcones.securite, const [Color(0xFF4E6177), Color(0xFF1F2B3A)], context.tr('Mon compte', 'My account'),
          context.tr('Profil, identité, sécurité, aide', 'Profile, identity, security, help'), [
        onglet(AppIcones.profil, context.tr('Mon profil', 'My profile'), 4),
        page(AppIcones.cloche, 'Notifications', const NotificationsScreen()),
        page(AppIcones.identite, context.tr('Vérification d’identité', 'Identity verification'), const IdentityScreen()),
        page(AppIcones.securite, context.tr('Sécurité du compte', 'Account security'), const SecurityScreen()),
        page(AppIcones.conseil, context.tr('Aide et support', 'Help and support'), const SupportScreen()),
        page(AppIcones.recherche, context.tr('Centre d’aide', 'Help centre'), const CentreAideScreen()),
      ]),
      if (PreferencesPortee.maybeOf(context) != null)
        _Module('preferences', sombre ? AppIcones.soleil : AppIcones.lune, const [Color(0xFF9670F0), Color(0xFF4A2399)],
            context.tr('Préférences', 'Preferences'), context.tr('Apparence et langue', 'Appearance and language'), [
          page(sombre ? AppIcones.soleil : AppIcones.lune, context.tr('Mode clair ou sombre', 'Light or dark mode'),
              const PreferencesScreen(section: SectionPreferences.apparence)),
          page(AppIcones.langue, context.tr('Changer de langue', 'Change language'), const PreferencesScreen(section: SectionPreferences.langue)),
        ]),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final modules = _modules(context);
    var rang = 0;
    return Drawer(
      backgroundColor: palette.surface,
      // Ouvert à droite : coins arrondis côté écran.
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.horizontal(left: Radius.circular(28))),
      semanticLabel: context.tr('Menu client', 'Client menu'),
      child: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(14, 10, 14, 24),
          children: [
            Apparition(rang: rang++, child: _CarteProfil(fermer: widget.fermer, ouvrirProfil: () => widget.choisirOnglet(4))),
            const SizedBox(height: AppSpace.l),
            Apparition(
              rang: rang++,
              child: _EnteteModule(
                icone: widget.ongletActif == 0 ? AppIcones.accueilPlein : AppIcones.accueil,
                couleurs: const [Color(0xFF7FA8F7), Color(0xFF2A5FCF)],
                titre: context.tr('Accueil', 'Home'),
                resume: context.tr('Solde et activités', 'Balance and activity'),
                actif: widget.ongletActif == 0,
                onTap: () => widget.choisirOnglet(0),
              ),
            ),
            for (final m in modules)
              Apparition(
                rang: rang++,
                child: _Section(
                  module: m,
                  ouvert: _ouvert == m.cle,
                  basculer: () => setState(() => _ouvert = _ouvert == m.cle ? null : m.cle),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// Carte bleue du haut : initiales, nom, numéro de compte ; ouvre le profil.
class _CarteProfil extends StatelessWidget {
  final VoidCallback fermer;
  final VoidCallback ouvrirProfil;
  const _CarteProfil({required this.fermer, required this.ouvrirProfil});

  @override
  Widget build(BuildContext context) {
    final f = SessionClient.maybeOf(context)?.fiche;
    String initiale(String? t) => t == null || t.trim().isEmpty ? '' : t.trim()[0].toUpperCase();
    final initiales = '${initiale(f?.prenoms)}${initiale(f?.nom)}';
    final nom = [f?.prenoms ?? '', f?.nom ?? ''].where((e) => e.trim().isNotEmpty).join(' ');
    final detail = f?.numeroCompte != null ? 'Compte n° ${f!.numeroCompte}' : (f?.telephone.isNotEmpty == true ? f!.telephone : 'NTÊMO Fin');
    return Container(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(22),
        gradient: const LinearGradient(begin: Alignment.centerLeft, end: Alignment.centerRight, colors: [Color(0xFF173A86), Color(0xFF2A5FCF), Color(0xFF4F86F7)]),
        boxShadow: [BoxShadow(color: AppColors.blue.withValues(alpha: .28), blurRadius: 18, offset: const Offset(0, 8))],
      ),
      padding: const EdgeInsets.fromLTRB(16, 10, 6, 16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          const Expanded(
            child: Text.rich(TextSpan(children: [
              TextSpan(text: 'NTÊMO', style: TextStyle(fontWeight: FontWeight.w900, fontStyle: FontStyle.italic, letterSpacing: -.4)),
              TextSpan(text: ' Fin', style: TextStyle(fontWeight: FontWeight.w500, fontStyle: FontStyle.italic)),
            ]), style: TextStyle(color: Colors.white, fontSize: 17)),
          ),
          IconButton(
            tooltip: context.tr('Fermer le menu', 'Close menu'),
            onPressed: fermer,
            color: Colors.white,
            icon: const Icon(AppIcones.fermer),
          ),
        ]),
        const SizedBox(height: 6),
        Semantics(
          button: true,
          label: context.tr('Voir mon profil', 'View my profile'),
          onTap: ouvrirProfil,
          excludeSemantics: true,
          child: Pression(
            onTap: ouvrirProfil,
            child: GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTap: ouvrirProfil,
              child: Row(children: [
                Container(
                  width: 50,
                  height: 50,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: Colors.white.withValues(alpha: .2),
                    border: Border.all(color: Colors.white, width: 2),
                  ),
                  child: initiales.isEmpty
                      ? const Icon(AppIcones.profil, color: Colors.white)
                      : Text(initiales, style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w800)),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(nom.isEmpty ? context.tr('Mon compte', 'My account') : nom,
                        maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 2),
                    Text(detail, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Color(0xD9FFFFFF), fontSize: 12)),
                    const SizedBox(height: 2),
                    Text(context.tr('Voir mon profil', 'View my profile'),
                        style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w700, decoration: TextDecoration.underline, decorationColor: Colors.white)),
                  ]),
                ),
                const Padding(padding: EdgeInsets.only(right: 10), child: Icon(AppIcones.suivant, color: Colors.white, size: 18)),
              ]),
            ),
          ),
        ),
      ]),
    );
  }
}

/// Ligne d'un module : pastille ronde en couleur, titre, résumé, et flèche (qui pivote si dépliant).
class _EnteteModule extends StatelessWidget {
  final IconData icone;
  final List<Color> couleurs;
  final String titre;
  final String resume;
  final VoidCallback onTap;
  final bool actif;

  /// null : pas dépliant (Accueil) ; sinon, déplié ou non.
  final bool? deplie;
  const _EnteteModule({
    required this.icone,
    required this.couleurs,
    required this.titre,
    required this.resume,
    required this.onTap,
    this.actif = false,
    this.deplie,
  });

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Semantics(
      button: true,
      expanded: deplie,
      selected: actif,
      label: '$titre. $resume',
      excludeSemantics: true,
      onTap: onTap,
      child: Material(
        color: actif || deplie == true ? palette.surfaceContainerLow : Colors.transparent,
        borderRadius: BorderRadius.circular(18),
        child: InkWell(
          borderRadius: BorderRadius.circular(18),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
            child: Row(children: [
              Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: couleurs),
                ),
                child: Icon(icone, size: 20, color: Colors.white),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(titre, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: palette.onSurface)),
                  Text(resume, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, color: palette.onSurfaceVariant)),
                ]),
              ),
              AnimatedRotation(
                turns: deplie == true ? .25 : 0,
                duration: Mouvement.reduit(context) ? Duration.zero : Mouvement.court,
                child: Icon(AppIcones.suivant, size: 18, color: palette.onSurfaceVariant),
              ),
            ]),
          ),
        ),
      ),
    );
  }
}

/// Un module dépliant : son en-tête, puis ses options sous un trait, qui apparaissent en glissant.
class _Section extends StatelessWidget {
  final _Module module;
  final bool ouvert;
  final VoidCallback basculer;
  const _Section({required this.module, required this.ouvert, required this.basculer});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final reduit = Mouvement.reduit(context);
    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        _EnteteModule(
          icone: module.icone,
          couleurs: module.couleurs,
          titre: module.titre,
          resume: module.resume,
          deplie: ouvert,
          actif: module.options.any((o) => o.active),
          onTap: basculer,
        ),
        ClipRect(
          child: AnimatedSize(
            duration: reduit ? Duration.zero : Mouvement.moyen,
            curve: Mouvement.pose,
            alignment: Alignment.topCenter,
            child: !ouvert
                ? const SizedBox(width: double.infinity)
                : Container(
                    margin: const EdgeInsets.fromLTRB(29, 2, 0, 6),
                    padding: const EdgeInsets.only(left: 12),
                    decoration: BoxDecoration(border: Border(left: BorderSide(color: palette.outlineVariant, width: 2))),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                      for (final (i, o) in module.options.indexed) Apparition(rang: i, child: _LigneOption(option: o)),
                    ]),
                  ),
          ),
        ),
      ]),
    );
  }
}

class _LigneOption extends StatelessWidget {
  final _Option option;
  const _LigneOption({required this.option});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final o = option;
    return Semantics(
      button: true,
      selected: o.active,
      child: Material(
        color: o.active ? palette.primaryContainer : Colors.transparent,
        borderRadius: BorderRadius.circular(12),
        child: InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: o.onTap,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 46),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 10),
              child: Row(children: [
                Icon(o.icone, size: 19, color: o.active ? palette.primary : palette.onSurfaceVariant),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(o.libelle,
                      style: TextStyle(fontSize: 14, fontWeight: o.active ? FontWeight.w700 : FontWeight.w500, color: o.active ? palette.primary : palette.onSurface)),
                ),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}
