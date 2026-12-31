import 'dart:async';

import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';
import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/mouvement.dart';
import '../savings/save_screen.dart';
import '../withdrawals/withdraw_screen.dart';
import '../argent/historique_screen.dart';
import '../argent/ligne_operation.dart';
import '../../models/argent.dart';
import '../../services/argent_client.dart';
import '../../services/regles.dart';
import '../vaults/coffre_carte.dart';
import '../vaults/coffre_screen.dart';
import '../vaults/montant_coffre_screen.dart';
import '../vaults/vaults_screen.dart';
import '../collectes/collectes_screen.dart';
import '../tontines/tontine_screen.dart';
import '../../models/tontine.dart';
import '../notifications/notifications_screen.dart';
import '../tontines/invitation_tontine_screen.dart';
import '../tontines/tontine_detail_screen.dart';
import '../../services/tontines_suivi.dart';
import '../identity/identity_screen.dart';
import '../../services/session.dart';
import '../../core/app_icones.dart';

class HomeScreen extends StatefulWidget {
  final VoidCallback? ouvrirProfil;
  final VoidCallback? ouvrirMenu;
  const HomeScreen({super.key, this.ouvrirProfil, this.ouvrirMenu});
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

/// Accueil : le solde d'abord, les quatre gestes du quotidien, puis seulement ce qui demande
/// l'attention du client (identité, invitations, cotisation). Ce qui est vide ne s'affiche pas.
class _HomeScreenState extends State<HomeScreen> {
  /// Montants masqués (dans un lieu public, par exemple). Le choix vaut pour la session.
  bool _masque = false;

  void _open(BuildContext context, Widget page) =>
      Navigator.push(context, MaterialPageRoute(builder: (_) => page));

  /// Identité validée, compte pas encore ouvert dans le registre : l'ouverture se fait sur le serveur
  /// juste après la décision de l'établissement. On relit le compte quelques fois, sans rien demander.
  Timer? _relecture;
  int _relectures = 0;

  void _relireOuverture(ArgentClient argent) {
    if (_relecture != null || _relectures >= 10) return;
    _relecture = Timer(const Duration(seconds: 3), () async {
      _relectures++;
      await argent.rafraichir();
      _relecture = null;
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _relecture?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final session = SessionClient.of(context);
    final f = session.fiche;
    final prenom = f.prenoms.trim().split(RegExp(r'\s+')).first;
    final argent = ArgentPortee.of(context);
    final c = argent.compte;
    final compteOuvert = c?.ouvert == true ? c : null;
    // Juste après la validation : le compte s'ouvre sur le serveur, le solde arrive.
    final enOuverture = f.niveauKyc >= 2 && c != null && !c.ouvert && f.numeroCompte != null && argent.erreur == null && _relectures < 10;
    if (enOuverture) WidgetsBinding.instance.addPostFrameCallback((_) => _relireOuverture(argent));
    var rang = 0;
    Widget bloc(Widget enfant) => Apparition(rang: rang++, child: enfant);

    final attention = <Widget>[
      if (f.niveauKyc < 2) _bandeauIdentite(context, session),
      ..._invitations(context),
      ?_prochaineCotisation(context),
    ];
    final coffres = compteOuvert?.listeCoffres ?? const <CoffreClient>[];

    return Scaffold(
      body: RefreshIndicator(
        onRefresh: argent.rafraichir,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(
            AppSpace.page,
            AppSpace.l,
            AppSpace.page,
            AppSpace.xxl,
          ),
          children: [
            bloc(
              Row(
                children: [
                  if (widget.ouvrirMenu case final ouvrir?) ...[
                    IconButton(
                      tooltip: context.tr('Menu client', 'Client menu'),
                      onPressed: ouvrir,
                      icon: const Icon(AppIcones.menu),
                    ),
                    const SizedBox(width: AppSpace.m),
                  ],
                  Expanded(
                    child: Semantics(
                      label: prenom.isEmpty
                          ? context.tr('Bonjour', "Hello")
                          : context.tr('Bonjour $prenom', 'Hello $prenom'),
                      excludeSemantics: true,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          if (prenom.isNotEmpty)
                            Text(
                              context.tr('Bonjour', "Hello"),
                              style: TextStyle(
                                fontSize: 13,
                                color: Theme.of(
                                  context,
                                ).colorScheme.onSurfaceVariant,
                              ),
                            ),
                          Text(
                            prenom.isEmpty
                                ? context.tr('Bonjour', "Hello")
                                : prenom,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 21,
                              color: Theme.of(context).colorScheme.onSurface,
                              fontWeight: FontWeight.w800,
                              letterSpacing: -.4,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const ClocheNotifications(),
                  const SizedBox(width: AppSpace.s),
                  if (widget.ouvrirProfil case final ouvrir?)
                    IconButton(
                      tooltip: context.tr('Ouvrir le profil', 'Open profile'),
                      onPressed: ouvrir,
                      padding: EdgeInsets.zero,
                      icon: _Initiales(prenoms: f.prenoms, nom: f.nom),
                    )
                  else
                    _Initiales(prenoms: f.prenoms, nom: f.nom),
                ],
              ),
            ),
            if (compteOuvert != null) ...[
              vGap(AppSpace.xl),
              bloc(
                _CarteSolde(
                  total: compteOuvert.total,
                  disponible: compteOuvert.solde,
                  coffres: compteOuvert.coffres,
                  masque: _masque,
                  onMasquer: () => setState(() => _masque = !_masque),
                  mention: f.numeroCompte == null
                      ? context.tr(
                          'Fonds détenus par votre établissement financier.',
                          "Funds held by your financial institution.",
                        )
                      : 'Compte d’épargne n° ${f.numeroCompte}',
                ),
              ),
              vGap(AppSpace.xl),
              bloc(
                appCard(
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        child: _Geste(
                          icone: AppIcones.depot,
                          libelle: context.tr('Déposer', "Deposit"),
                          principal: true,
                          onTap: () => _open(context, const SaveScreen()),
                        ),
                      ),
                      Expanded(
                        child: _Geste(
                          icone: AppIcones.retrait,
                          libelle: context.tr('Retirer', "Withdraw"),
                          onTap: () => _open(context, const WithdrawScreen()),
                        ),
                      ),
                      Expanded(
                        child: _Geste(
                          icone: AppIcones.epargner,
                          libelle: context.tr('Épargner', "Save"),
                          onTap: () => _open(context, const EpargnerScreen()),
                        ),
                      ),
                      Expanded(
                        child: _Geste(
                          icone: AppIcones.historique,
                          libelle: context.tr('Historique', "History"),
                          onTap: () => _open(context, const HistoriqueScreen()),
                        ),
                      ),
                    ],
                  ),
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpace.xs,
                    vertical: AppSpace.m,
                  ),
                ),
              ),
              vGap(AppSpace.xl),
              bloc(sectionTitle(context.tr('Mes activités', 'My activity'))),
              bloc(_Activites(
                compte: compteOuvert,
                tontines: TontinesPortee.maybeOf(context)?.donnees?.tontines ?? const [],
                masque: _masque,
                ouvrir: (page) => _open(context, page),
              )),
            ] else if (c == null &&
                argent.chargement &&
                argent.erreur == null) ...[
              vGap(AppSpace.xl),
              Semantics(
                label: context.tr('Chargement de votre compte', "Loading your account"),
                child: const Column(children: [
                  Squelette(hauteur: 190, rayon: 26),
                  SizedBox(height: AppSpace.l),
                  Squelette(hauteur: 86),
                  SizedBox(height: AppSpace.l),
                  Row(children: [
                    Expanded(child: Squelette(hauteur: 130)),
                    SizedBox(width: AppSpace.m),
                    Expanded(child: Squelette(hauteur: 130)),
                  ]),
                ]),
              ),
            ] else if (enOuverture) ...[
              vGap(AppSpace.l),
              bloc(
                appCard(
                  EmptyState(
                    icon: AppIcones.portefeuille,
                    title: context.tr('Ouverture de votre compte', 'Opening your account'),
                    message: context.tr(
                      'Compte d’épargne n° ${f.numeroCompte} validé par votre établissement. Votre solde s’affiche dans un instant.',
                      'Savings account no. ${f.numeroCompte} approved by your institution. Your balance will appear shortly.',
                    ),
                  ),
                ),
              ),
            ] else if (f.niveauKyc >= 2 && argent.erreur == null) ...[
              vGap(AppSpace.l),
              bloc(
                appCard(
                  EmptyState(
                    icon: AppIcones.portefeuille,
                    title: c == null
                        ? context.tr(
                            'Solde indisponible',
                            "Balance unavailable",
                          )
                        : context.tr(
                            'Compte d’épargne indisponible',
                            "Savings account unavailable",
                          ),
                    message: context.tr(
                      'Actualisez la page pour vérifier la disponibilité de votre compte.',
                      "Refresh the page to check whether your account is available.",
                    ),
                  ),
                ),
              ),
            ],
            for (final a in attention) ...[vGap(AppSpace.m), bloc(a)],
            if (argent.erreur != null) ...[
              vGap(AppSpace.m),
              appErreur(argent.erreur),
            ],
            if (compteOuvert != null && compteOuvert.operations.isNotEmpty) ...[
              bloc(
                sectionTitle(
                  context.tr('Dernières opérations', "Recent activity"),
                  action: context.tr('Tout voir', "See all"),
                  onAction: () => _open(context, const HistoriqueScreen()),
                ),
              ),
              bloc(
                appCard(
                  Column(
                    children: [
                      for (final (i, op)
                          in compteOuvert.operations.take(3).indexed) ...[
                        if (i > 0)
                          Divider(
                            height: 1,
                            color: Theme.of(context).colorScheme.outlineVariant,
                          ),
                        LigneOperation(op: op),
                      ],
                    ],
                  ),
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpace.l,
                    vertical: AppSpace.s,
                  ),
                ),
              ),
            ],
            if (coffres.isNotEmpty) ...[
              bloc(
                sectionTitle(
                  context.tr('Mes coffres', "My vaults"),
                  action: context.tr('Tout voir', "See all"),
                  onAction: () => _open(context, const VaultsScreen()),
                ),
              ),
              bloc(
                SizedBox(
                  height: 148,
                  child: ListView.separated(
                    scrollDirection: Axis.horizontal,
                    clipBehavior: Clip.none,
                    itemCount: coffres.length,
                    separatorBuilder: (_, _) =>
                        const SizedBox(width: AppSpace.m),
                    itemBuilder: (_, i) => _CoffreMini(
                      coffre: coffres[i],
                      masque: _masque,
                      onTap: () =>
                          _open(context, CoffreScreen(coffreId: coffres[i].id)),
                    ),
                  ),
                ),
              ),
            ] else if (compteOuvert != null) ...[
              vGap(AppSpace.xl),
              bloc(
                _Suggestion(
                  icone: AppIcones.coffre,
                  titre: context.tr(
                    'Créez votre premier coffre',
                    "Create your first vault",
                  ),
                  texte: context.tr(
                    'Mettez de côté pour un projet : maison, études, voyage…',
                    "Save for a goal such as a home, education or travel.",
                  ),
                  onTap: () => _open(context, const VaultsScreen()),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  /// Invitations à des tontines reçues par numéro : en évidence, juste sous les gestes.
  List<Widget> _invitations(BuildContext context) {
    final invitations =
        TontinesPortee.maybeOf(context)?.donnees?.invitations ?? const [];
    if (invitations.isEmpty) return const [];
    return [
      Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          sectionTitle(
            invitations.length == 1
                ? 'Invitation à une tontine'
                : 'Invitations à des tontines (${invitations.length})',
          ),
          for (final i in invitations.take(2))
            CarteInvitation(
              invitation: i,
              onTap: () =>
                  _open(context, InvitationTontineScreen(invitation: i)),
            ),
          if (invitations.length > 2)
            Text(
              'Et ${invitations.length - 2} autre${invitations.length > 3 ? 's' : ''} dans l’onglet Tontines.',
              style: TextStyle(
                fontSize: 12,
                color: Theme.of(context).colorScheme.onSurfaceVariant,
              ),
            ),
        ],
      ),
    ];
  }

  /// Cotisation de tontine la plus proche (ou en retard) ; rien s'il n'y en a pas.
  Widget? _prochaineCotisation(BuildContext context) {
    final p = TontinesPortee.maybeOf(context)?.donnees?.prochaineCotisation;
    if (p == null) return null;
    final enRetard = p.cotisation.statut == 'EN_RETARD';
    final couleur = enRetard ? AppColors.rouge : AppColors.blue;
    return _Rappel(
      icone: enRetard ? AppIcones.attention : AppIcones.calendrier,
      couleur: couleur,
      titre: '${fcfa(p.tontine.cotisation)} · ${p.tontine.nom}',
      texte: enRetard
          ? 'Tour ${p.cotisation.tour} en retard : payez au plus vite.'
          : 'Cotisation du tour ${p.cotisation.tour} · ${_quand(p.cotisation.jour)}',
      action: p.cotisation.payable
          ? context.tr('Payer', "Pay")
          : context.tr('Voir', "View"),
      onTap: () => _open(context, TontineDetailScreen(tontineId: p.tontine.id)),
    );
  }

  /// « aujourd'hui », « demain », « dans 3 jours », puis la date.
  static String _quand(DateTime jour) {
    final n = DateTime.now();
    final ecart = DateTime(
      jour.year,
      jour.month,
      jour.day,
    ).difference(DateTime(n.year, n.month, n.day)).inDays;
    return switch (ecart) {
      0 => 'aujourd’hui',
      1 => 'demain',
      > 1 && < 7 => 'dans $ecart jours',
      _ => 'le ${jourLisible(jour)}',
    };
  }

  /// Tant que l'identité n'est pas vérifiée, le compte d'épargne n'est pas ouvert : on le dit.
  Widget _bandeauIdentite(BuildContext context, SessionClient session) {
    final d = session.dernierDossier;
    final (titre, texte, action) = session.dossierEnExamen
        ? (
            context.tr('Dossier en cours d’examen', "Application under review"),
            context.tr(
              'Votre établissement vérifie votre identité.',
              "Your institution is verifying your identity.",
            ),
            context.tr('Voir', "View"),
          )
        : d != null && d.statut == 'A_COMPLETER'
        ? (
            context.tr('Dossier à compléter', "More information needed"),
            d.motif ?? 'Votre établissement demande un complément.',
            context.tr('Compléter', "Complete"),
          )
        : d != null && d.statut == 'REFUSE'
        ? (
            context.tr('Dossier refusé', "Application declined"),
            d.motif ?? 'Envoyez un nouveau dossier.',
            context.tr('Recommencer', "Start again"),
          )
        : (
            context.tr(
              'Ouvrez votre compte d’épargne',
              "Open your savings account",
            ),
            context.tr(
              'Choisissez votre établissement, puis envoyez votre pièce d’identité et un selfie.',
              "Choose your institution, then submit your ID and a selfie.",
            ),
            context.tr('Ouvrir', "Open"),
          );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _FondAccueil(
          child: Padding(
            padding: const EdgeInsets.all(AppSpace.xl),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Icon(
                  AppIcones.identite,
                  color: Color(0xFF8FE4C2),
                  size: 30,
                ),
                vGap(AppSpace.m),
                Text(titre, style: AppTexte.montant(25, couleur: Colors.white)),
                vGap(AppSpace.s),
                Text(
                  texte,
                  style: const TextStyle(color: Colors.white, height: 1.4),
                ),
                vGap(AppSpace.l),
                FilledButton(
                  style: FilledButton.styleFrom(
                    foregroundColor: AppColors.navy,
                    backgroundColor: Colors.white,
                  ),
                  onPressed: () => _open(context, const IdentityScreen()),
                  child: Text(action),
                ),
              ],
            ),
          ),
        ),
        vGap(AppSpace.m),
        appCard(
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                context.tr('Votre parcours', 'Your progress'),
                style: AppTexte.titreSection,
              ),
              vGap(AppSpace.m),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _EtapeCompte(
                    libelle: context.tr('Inscription', 'Sign-up'),
                    icone: AppIcones.coche,
                    terminee: true,
                  ),
                  _EtapeCompte(
                    libelle: context.tr('Documents', 'Documents'),
                    icone: AppIcones.pieceIdentite,
                    terminee: session.dossierEnExamen,
                  ),
                  _EtapeCompte(
                    libelle: context.tr('Validation', 'Approval'),
                    icone: AppIcones.identite,
                  ),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _EtapeCompte extends StatelessWidget {
  final String libelle;
  final IconData icone;
  final bool terminee;
  const _EtapeCompte({
    required this.libelle,
    required this.icone,
    this.terminee = false,
  });

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Expanded(
      child: Column(
        children: [
          CircleAvatar(
            backgroundColor: terminee
                ? palette.secondaryContainer
                : palette.surfaceContainerHigh,
            foregroundColor: terminee
                ? palette.secondary
                : palette.onSurfaceVariant,
            child: Icon(icone, size: 20),
          ),
          vGap(AppSpace.s),
          Text(
            libelle,
            textAlign: TextAlign.center,
            style: Theme.of(context).textTheme.labelMedium,
          ),
        ],
      ),
    );
  }
}

/// Initiales du client dans une pastille (jamais la photo du selfie : elle sert seulement à la
/// vérification d'identité).
class _Initiales extends StatelessWidget {
  final String prenoms;
  final String nom;
  const _Initiales({required this.prenoms, required this.nom});

  @override
  Widget build(BuildContext context) {
    String premiere(String t) =>
        t.trim().isEmpty ? '' : t.trim()[0].toUpperCase();
    final texte = '${premiere(prenoms)}${premiere(nom)}';
    return ExcludeSemantics(
      child: Container(
        width: 46,
        height: 46,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: Theme.of(context).colorScheme.primaryContainer,
          shape: BoxShape.circle,
        ),
        child: texte.isEmpty
            ? Icon(
                AppIcones.profil,
                color: Theme.of(context).colorScheme.primary,
              )
            : Text(
                texte,
                style: TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w800,
                  color: Theme.of(context).colorScheme.primary,
                ),
              ),
      ),
    );
  }
}

/// Carte du solde : le total en grand, le détail en retrait, l'œil pour masquer les montants.
class _CarteSolde extends StatelessWidget {
  final int total;
  final int disponible;
  final int coffres;
  final bool masque;
  final VoidCallback onMasquer;
  final String mention;
  const _CarteSolde({
    required this.total,
    required this.disponible,
    required this.coffres,
    required this.masque,
    required this.onMasquer,
    required this.mention,
  });

  @override
  Widget build(BuildContext context) => _FondAccueil(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(22, 14, 10, 20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      context.tr('Solde total épargné', "Total savings"),
                      style: TextStyle(
                        color: Colors.white70,
                        fontSize: 13,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
                  IconButton(
                    tooltip: masque
                        ? context.tr('Afficher les montants', "Show balances")
                        : context.tr('Masquer les montants', "Hide balances"),
                    onPressed: onMasquer,
                    color: Colors.white70,
                    iconSize: 20,
                    icon: Icon(masque ? AppIcones.masquer : AppIcones.voir),
                  ),
                ],
              ),
              FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: MontantAnime(
                  valeur: total,
                  masque: masque,
                  style: AppTexte.montant(36, couleur: Colors.white),
                ),
              ),
              vGap(AppSpace.l),
              Padding(
                padding: const EdgeInsets.only(right: 12),
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 12,
                  ),
                  decoration: BoxDecoration(
                    color: Colors.white.withValues(alpha: .12),
                    borderRadius: BorderRadius.circular(18),
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: _Detail(
                          libelle: context.tr('Disponible', "Available"),
                          valeur: disponible,
                          masque: masque,
                        ),
                      ),
                      Container(width: 1, height: 30, color: Colors.white24),
                      const SizedBox(width: 14),
                      Expanded(
                        child: _Detail(
                          libelle: context.tr('Dans les coffres', "In vaults"),
                          valeur: coffres,
                          masque: masque,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              vGap(AppSpace.m),
              Padding(
                padding: const EdgeInsets.only(right: 12),
                child: Text(
                  mention,
                  style: const TextStyle(color: Colors.white70, fontSize: 11),
                ),
              ),
            ],
          ),
        ),
      ],
    ),
  );
}

/// Signature commune aux deux états principaux de l’accueil.
class _FondAccueil extends StatelessWidget {
  final Widget child;
  const _FondAccueil({required this.child});

  @override
  Widget build(BuildContext context) => DecoratedBox(
    decoration: BoxDecoration(borderRadius: BorderRadius.circular(26), boxShadow: const [BoxShadow(color: Color(0x402A5FCF), blurRadius: 28, offset: Offset(0, 12))]),
    child: ClipRRect(
    borderRadius: BorderRadius.circular(26),
    child: DecoratedBox(
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.centerLeft,
          end: Alignment.topRight,
          colors: [Color(0xFF1A3F8F), Color(0xFF2A5FCF), Color(0xFF4F86F7)],
        ),
      ),
      child: CustomPaint(painter: const _LignesAccueil(), child: child),
    ),
    ),
  );
}

class _LignesAccueil extends CustomPainter {
  const _LignesAccueil();

  @override
  void paint(Canvas canvas, Size size) {
    // Deux grands cercles translucides, comme sur une carte bancaire.
    final cercle = Paint()..color = Colors.white.withValues(alpha: .08);
    canvas.drawCircle(Offset(size.width * .92, size.height * .05), size.height * .62, cercle);
    canvas.drawCircle(Offset(size.width * .78, size.height * 1.05), size.height * .42, cercle);
    canvas.drawCircle(Offset(size.width * .08, size.height * 1.1), size.height * .3, Paint()..color = Colors.white.withValues(alpha: .05));
  }

  @override
  bool shouldRepaint(_LignesAccueil oldDelegate) => false;
}

class _Detail extends StatelessWidget {
  final String libelle;
  final int valeur;
  final bool masque;
  const _Detail({
    required this.libelle,
    required this.valeur,
    required this.masque,
  });
  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(
        libelle,
        style: const TextStyle(color: Colors.white70, fontSize: 12),
      ),
      vGap(2),
      FittedBox(
        fit: BoxFit.scaleDown,
        alignment: Alignment.centerLeft,
        child: MontantAnime(
          valeur: valeur,
          masque: masque,
          style: AppTexte.montant(16, couleur: Colors.white),
        ),
      ),
    ],
  );
}

/// Un geste du quotidien : pastille ronde et libellé court. Le premier (Déposer) est plein.
class _Geste extends StatelessWidget {
  final IconData icone;
  final String libelle;
  final bool principal;
  final VoidCallback onTap;
  const _Geste({
    required this.icone,
    required this.libelle,
    required this.onTap,
    this.principal = false,
  });

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: libelle,
    excludeSemantics: true,
    onTap: onTap,
    child: Pression(
      onTap: onTap,
      child: GestureDetector(
        onTap: onTap,
        behavior: HitTestBehavior.opaque,
        child: SizedBox(
          width: double.infinity,
          child: Column(
            children: [
              Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(
                  color: principal
                      ? AppColors.blue
                      : Theme.of(context).colorScheme.primaryContainer,
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Icon(
                  icone,
                  color: principal
                      ? Colors.white
                      : Theme.of(context).colorScheme.primary,
                  size: 24,
                ),
              ),
              vGap(AppSpace.s),
              Text(
                libelle,
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: Theme.of(context).colorScheme.onSurface,
                ),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}

/// Ce qui demande l'attention : pastille colorée, deux lignes, une action.
class _Rappel extends StatelessWidget {
  final IconData icone;
  final Color couleur;
  final String titre;
  final String texte;
  final String action;
  final VoidCallback onTap;
  const _Rappel({
    required this.icone,
    required this.couleur,
    required this.titre,
    required this.texte,
    required this.action,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) => appCard(
    Row(
      children: [
        Container(
          width: 44,
          height: 44,
          decoration: BoxDecoration(
            color: couleur.withValues(alpha: .1),
            borderRadius: BorderRadius.circular(14),
          ),
          child: Icon(icone, color: couleur, size: 22),
        ),
        const SizedBox(width: AppSpace.m),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                titre,
                style: TextStyle(
                  fontWeight: FontWeight.w800,
                  fontSize: 14,
                  color: Theme.of(context).colorScheme.onSurface,
                ),
              ),
              vGap(2),
              Text(
                texte,
                style: TextStyle(
                  fontSize: 12,
                  color: couleur == AppColors.rouge
                      ? Theme.of(context).colorScheme.error
                      : Theme.of(context).colorScheme.onSurfaceVariant,
                  height: 1.3,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(width: AppSpace.s),
        FilledButton(
          onPressed: onTap,
          style: FilledButton.styleFrom(
            minimumSize: const Size(0, 48),
            padding: const EdgeInsets.symmetric(horizontal: 16),
            backgroundColor: couleur.withValues(alpha: .1),
            foregroundColor: couleur,
            elevation: 0,
            textStyle: const TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w700,
            ),
          ),
          child: Text(action),
        ),
      ],
    ),
    padding: const EdgeInsets.fromLTRB(
      AppSpace.l,
      AppSpace.m,
      AppSpace.m,
      AppSpace.m,
    ),
  );
}

/// Suggestion discrète (pas d'état vide envahissant) : une ligne, un chevron.
class _Suggestion extends StatelessWidget {
  final IconData icone;
  final String titre;
  final String texte;
  final VoidCallback onTap;
  const _Suggestion({
    required this.icone,
    required this.titre,
    required this.texte,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: '$titre. $texte',
    excludeSemantics: true,
    onTap: onTap,
    child: Pression(
      onTap: onTap,
      child: Material(
        color: Theme.of(context).colorScheme.secondaryContainer,
        borderRadius: BorderRadius.circular(22),
        child: InkWell(
          borderRadius: BorderRadius.circular(22),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(AppSpace.l),
            child: Row(
              children: [
                Icon(
                  icone,
                  color: Theme.of(context).colorScheme.secondary,
                  size: 26,
                ),
                const SizedBox(width: AppSpace.m),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        titre,
                        style: TextStyle(
                          fontWeight: FontWeight.w800,
                          fontSize: 14,
                          color: Theme.of(context).colorScheme.onSurface,
                        ),
                      ),
                      vGap(2),
                      Text(
                        texte,
                        style: TextStyle(
                          fontSize: 12,
                          color: Theme.of(context).colorScheme.onSurfaceVariant,
                        ),
                      ),
                    ],
                  ),
                ),
                Icon(
                  AppIcones.suivant,
                  color: Theme.of(context).colorScheme.secondary,
                ),
              ],
            ),
          ),
        ),
      ),
    ),
  );
}

/// Coffre en miniature, pour le carrousel de l'accueil.
class _CoffreMini extends StatelessWidget {
  final CoffreClient coffre;
  final bool masque;
  final VoidCallback onTap;
  const _CoffreMini({
    required this.coffre,
    required this.masque,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final k = coffre;
    final p = k.progression;
    final couleur = k.objectifAtteint
        ? vertReussite
        : couleurCoffre(k.categorie);
    final montant = masque ? '••••• FCFA' : fcfa(k.solde);
    return Semantics(
      button: true,
      label:
          '${k.nom}, $montant${p != null ? ', ${(p * 100).round()} % de l’objectif' : ''}',
      excludeSemantics: true,
      onTap: onTap,
      child: Pression(
        onTap: onTap,
        child: SizedBox(
          width: 164,
          child: appCard(
            InkWell(
              onTap: onTap,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  PastilleCoffre(categorie: k.categorie, taille: 38),
                  const Spacer(),
                  Text(
                    k.nom,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                      color: Theme.of(context).colorScheme.onSurfaceVariant,
                    ),
                  ),
                  vGap(2),
                  FittedBox(
                    fit: BoxFit.scaleDown,
                    alignment: Alignment.centerLeft,
                    child: Text(montant, style: AppTexte.montant(17)),
                  ),
                  vGap(AppSpace.s),
                  if (p != null)
                    BarreObjectif(valeur: p, couleur: couleur)
                  else
                    Text(
                      k.bloque && !k.libre ? 'Bloqué' : 'Libre',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w600,
                        color: Theme.of(context).colorScheme.onSurfaceVariant,
                      ),
                    ),
                ],
              ),
            ),
            padding: const EdgeInsets.all(14),
          ),
        ),
      ),
    );
  }
}

/// « Mes activités » : coffres, tontines, collectes et historique en cartes, deux par ligne. La
/// première est pleine (bleu vif) ; les barres se remplissent à l'affichage.
class _Activites extends StatelessWidget {
  final CompteClient compte;
  final List<Tontine> tontines;
  final bool masque;
  final void Function(Widget page) ouvrir;
  const _Activites({required this.compte, required this.tontines, required this.masque, required this.ouvrir});

  @override
  Widget build(BuildContext context) {
    final coffres = compte.listeCoffres;
    final objectifs = coffres.fold<int>(0, (t, k) => t + (k.objectif ?? 0));
    final dansObjectifs = coffres.where((k) => k.objectif != null).fold<int>(0, (t, k) => t + k.solde);
    final enCours = tontines.where((t) => t.enCours).toList();
    final suivie = enCours.isEmpty ? null : enCours.first;
    final montant = masque ? '•••••' : fcfa(compte.coffres);
    final cartes = [
      _CarteActivite(
        pleine: true,
        icone: AppIcones.coffre,
        titre: context.tr('Coffres', 'Vaults'),
        sousTitre: coffres.isEmpty ? context.tr('Aucun coffre', 'No vault yet') : '${coffres.length} · $montant',
        progression: objectifs == 0 ? null : dansObjectifs / objectifs,
        legende: objectifs == 0 ? context.tr('Fixez un objectif', 'Set a goal') : context.tr('des objectifs', 'of goals'),
        onTap: () => ouvrir(const VaultsScreen()),
      ),
      _CarteActivite(
        icone: AppIcones.tontine,
        titre: 'Tontines',
        sousTitre: tontines.isEmpty
            ? context.tr('Aucune pour l’instant', 'None yet')
            : context.tr('${enCours.length} en cours sur ${tontines.length}', '${enCours.length} active of ${tontines.length}'),
        progression: suivie?.tourCourant == null || suivie!.nbMembres == 0 ? null : suivie.tourCourant! / suivie.nbMembres,
        legende: suivie == null ? context.tr('Rejoignez un groupe', 'Join a group') : context.tr('tour ${suivie.tourCourant} sur ${suivie.nbMembres}', 'round ${suivie.tourCourant} of ${suivie.nbMembres}'),
        onTap: () => ouvrir(const TontineScreen()),
      ),
      _CarteActivite(
        icone: AppIcones.collecte,
        titre: context.tr('Collectes', 'Fundraisers'),
        sousTitre: context.tr('Mariage, deuil, projet…', 'Wedding, funeral, project…'),
        legende: context.tr('Ensemble pour un but', 'Together for a goal'),
        onTap: () => ouvrir(const CollectesScreen()),
      ),
      _CarteActivite(
        icone: AppIcones.historique,
        titre: context.tr('Historique', 'History'),
        sousTitre: compte.operations.isEmpty
            ? context.tr('Aucune opération', 'No transactions')
            : context.tr('${compte.operations.length} récentes', '${compte.operations.length} recent'),
        legende: context.tr('Dépôts, retraits, coffres', 'Deposits, withdrawals, vaults'),
        onTap: () => ouvrir(const HistoriqueScreen()),
      ),
    ];
    return Column(children: [
      for (var i = 0; i < cartes.length; i += 2) ...[
        if (i > 0) const SizedBox(height: AppSpace.m),
        IntrinsicHeight(
          child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Expanded(child: cartes[i]),
            const SizedBox(width: AppSpace.m),
            Expanded(child: cartes[i + 1]),
          ]),
        ),
      ],
    ]);
  }
}

class _CarteActivite extends StatelessWidget {
  final IconData icone;
  final String titre;
  final String sousTitre;
  final String legende;
  final double? progression;
  final bool pleine;
  final VoidCallback onTap;
  const _CarteActivite({
    required this.icone,
    required this.titre,
    required this.sousTitre,
    required this.legende,
    required this.onTap,
    this.progression,
    this.pleine = false,
  });

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final encre = pleine ? Colors.white : palette.onSurface;
    final doux = pleine ? Colors.white.withValues(alpha: .78) : palette.onSurfaceVariant;
    final p = progression?.clamp(0.0, 1.0);
    return Semantics(
      button: true,
      label: '$titre. $sousTitre. ${p == null ? legende : '${(p * 100).round()} % $legende'}',
      excludeSemantics: true,
      onTap: onTap,
      child: Pression(
        onTap: onTap,
        child: Material(
          color: pleine ? null : palette.surfaceContainerLow,
          borderRadius: BorderRadius.circular(22),
          clipBehavior: Clip.antiAlias,
          child: Ink(
            decoration: pleine
                ? const BoxDecoration(gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color(0xFF4F86F7), Color(0xFF1A3F8F)]))
                : null,
            child: InkWell(
              onTap: onTap,
              child: Padding(
                padding: const EdgeInsets.all(AppSpace.l),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Container(
                      width: 40,
                      height: 40,
                      decoration: BoxDecoration(shape: BoxShape.circle, color: pleine ? Colors.white.withValues(alpha: .18) : palette.surface),
                      child: Icon(icone, size: 21, color: pleine ? Colors.white : palette.primary),
                    ),
                    const Spacer(),
                    Icon(AppIcones.suivant, size: 16, color: doux),
                  ]),
                  const SizedBox(height: AppSpace.m),
                  Text(titre, style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800, color: encre)),
                  const SizedBox(height: 2),
                  Text(sousTitre, maxLines: 2, style: TextStyle(fontSize: 12, color: doux, height: 1.3)),
                  const Spacer(),
                  const SizedBox(height: AppSpace.m),
                  if (p != null) ...[
                    Row(children: [
                      Expanded(child: Text(legende, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11, color: doux))),
                      Text('${(p * 100).round()} %', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: encre)),
                    ]),
                    const SizedBox(height: 6),
                    BarreProgression(valeur: p, couleur: pleine ? Colors.white : palette.primary, fond: pleine ? Colors.white.withValues(alpha: .25) : palette.surface, hauteur: 6),
                  ] else
                    Text(legende, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11, color: doux)),
                ]),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
