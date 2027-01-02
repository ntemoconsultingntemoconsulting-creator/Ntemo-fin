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
import '../../core/widgets/carte_ntemo.dart';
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
      // Sous la barre d'état du téléphone : l'en-tête (avatar, cloche, menu) reste visible.
      body: SafeArea(
        bottom: false,
        child: RefreshIndicator(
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
            // Barre du haut, comme dans les grandes applications : l'avatar à gauche (vers le profil),
            // la cloche et le menu côte à côte à droite.
            bloc(
              Row(
                children: [
                  if (widget.ouvrirProfil case final ouvrir?)
                    Tooltip(
                      message: context.tr('Ouvrir le profil', 'Open profile'),
                      child: Semantics(
                        button: true,
                        label: context.tr('Ouvrir le profil', 'Open profile'),
                        excludeSemantics: true,
                        onTap: ouvrir,
                        child: Pression(
                          onTap: ouvrir,
                          child: GestureDetector(onTap: ouvrir, child: _Initiales(prenoms: f.prenoms, nom: f.nom)),
                        ),
                      ),
                    )
                  else
                    _Initiales(prenoms: f.prenoms, nom: f.nom),
                  const Spacer(),
                  const ClocheNotifications(),
                  if (widget.ouvrirMenu case final ouvrir?) ...[
                    const SizedBox(width: AppSpace.s),
                    IconButton(
                      tooltip: context.tr('Menu client', 'Client menu'),
                      onPressed: ouvrir,
                      style: IconButton.styleFrom(
                        backgroundColor: Theme.of(context).colorScheme.surface,
                        fixedSize: const Size(46, 46),
                        shadowColor: const Color(0x33003DA5),
                        elevation: 3,
                      ),
                      icon: Icon(AppIcones.menu, color: Theme.of(context).colorScheme.onSurface),
                    ),
                  ],
                ],
              ),
            ),
            // Le bonjour, en titre de page sous la barre : le prénom en grand, la date dessous.
            vGap(AppSpace.l),
            bloc(
              Semantics(
                header: true,
                label: '${prenom.isEmpty ? context.tr('Bonjour', "Hello") : context.tr('Bonjour $prenom', 'Hello $prenom')}. ${_dateDuJour(context)}',
                excludeSemantics: true,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(children: [
                      Text(
                        context.tr('Bonjour', "Hello"),
                        style: TextStyle(fontSize: 15, color: Theme.of(context).colorScheme.onSurfaceVariant, fontWeight: FontWeight.w500),
                      ),
                      const Text(' 👋', style: TextStyle(fontSize: 15)),
                    ]),
                    if (prenom.isNotEmpty)
                      Text(
                        prenom,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 28, color: Theme.of(context).colorScheme.onSurface, fontWeight: FontWeight.w800, letterSpacing: -.6, height: 1.2),
                      ),
                    const SizedBox(height: 2),
                    Text(_dateDuJour(context), style: TextStyle(fontSize: 13, color: Theme.of(context).colorScheme.onSurfaceVariant)),
                  ],
                ),
              ),
            ),
            if (compteOuvert != null) ...[
              vGap(AppSpace.l),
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
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: _Geste(
                        icone: AppIcones.depot,
                        libelle: context.tr('Déposer', "Deposit"),
                        couleur: AppColors.green,
                        principal: true,
                        onTap: () => _open(context, const SaveScreen()),
                      ),
                    ),
                    Expanded(
                      child: _Geste(
                        icone: AppIcones.retrait,
                        libelle: context.tr('Retirer', "Withdraw"),
                        couleur: AppColors.blue,
                        onTap: () => _open(context, const WithdrawScreen()),
                      ),
                    ),
                    Expanded(
                      child: _Geste(
                        icone: AppIcones.epargner,
                        libelle: context.tr('Épargner', "Save"),
                        couleur: const Color(0xFFB45309),
                        onTap: () => _open(context, const EpargnerScreen()),
                      ),
                    ),
                    Expanded(
                      child: _Geste(
                        icone: AppIcones.historique,
                        libelle: context.tr('Historique', "History"),
                        couleur: const Color(0xFF6A3FD0),
                        onTap: () => _open(context, const HistoriqueScreen()),
                      ),
                    ),
                  ],
                ),
              ),
              // Ce qui demande l'attention, juste sous les gestes : on le voit sans défiler.
              for (final a in attention) ...[vGap(AppSpace.m), bloc(a)],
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
            if (compteOuvert == null)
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
                Container(
                  decoration: BoxDecoration(color: Theme.of(context).colorScheme.surfaceContainerLow, borderRadius: BorderRadius.circular(20)),
                  clipBehavior: Clip.antiAlias,
                  child: Column(
                    children: [
                      for (final (i, op) in compteOuvert.operations.take(3).indexed) ...[
                        if (i > 0) Divider(height: 1, indent: 68, endIndent: AppSpace.l, color: Theme.of(context).colorScheme.outlineVariant),
                        Material(
                          type: MaterialType.transparency,
                          child: InkWell(
                            onTap: () => _open(context, const HistoriqueScreen()),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(horizontal: AppSpace.l, vertical: AppSpace.xs),
                              child: LigneOperation(op: op),
                            ),
                          ),
                        ),
                      ],
                    ],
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

  /// « Mercredi 31 décembre » (ou en anglais).
  static String _dateDuJour(BuildContext context) {
    final d = DateTime.now();
    const jours = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
    const mois = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    return context.tr('${jours[d.weekday - 1]} ${d.day} ${mois[d.month - 1]}', '${days[d.weekday - 1]}, ${months[d.month - 1]} ${d.day}');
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
                    lienSuivant: true,
                  ),
                  _EtapeCompte(
                    libelle: context.tr('Documents', 'Documents'),
                    icone: AppIcones.pieceIdentite,
                    terminee: session.dossierEnExamen,
                    enCours: !session.dossierEnExamen,
                    lienPrecedent: true,
                    lienSuivant: true,
                  ),
                  _EtapeCompte(
                    libelle: context.tr('Validation', 'Approval'),
                    icone: AppIcones.identite,
                    enCours: session.dossierEnExamen,
                    lienPrecedent: true,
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
  final bool enCours;
  final bool lienPrecedent;
  final bool lienSuivant;
  const _EtapeCompte({
    required this.libelle,
    required this.icone,
    this.terminee = false,
    this.enCours = false,
    this.lienPrecedent = false,
    this.lienSuivant = false,
  });

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final fait = AppColors.green;
    Widget trait(bool visible, bool plein) => Expanded(
          child: visible ? Container(height: 3, decoration: BoxDecoration(color: plein ? fait : palette.outlineVariant, borderRadius: BorderRadius.circular(2))) : const SizedBox(),
        );
    return Expanded(
      child: Column(
        children: [
          Row(children: [
            trait(lienPrecedent, terminee || enCours),
            Container(
              width: 42,
              height: 42,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: terminee ? fait : enCours ? palette.primary : palette.surfaceContainerHigh,
                boxShadow: enCours ? [BoxShadow(color: palette.primary.withValues(alpha: .3), blurRadius: 10, offset: const Offset(0, 4))] : null,
              ),
              child: Icon(terminee ? AppIcones.coche : icone, size: 19, color: terminee || enCours ? Colors.white : palette.onSurfaceVariant),
            ),
            trait(lienSuivant, terminee),
          ]),
          vGap(AppSpace.s),
          Text(
            libelle,
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 12, fontWeight: enCours ? FontWeight.w800 : FontWeight.w600, color: enCours ? palette.primary : palette.onSurfaceVariant),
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
        width: 48,
        height: 48,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          gradient: const LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color(0xFF4F86F7), AppColors.blue]),
          border: Border.all(color: Colors.white, width: 2.5),
          boxShadow: const [BoxShadow(color: Color(0x332A5FCF), blurRadius: 12, offset: Offset(0, 4))],
        ),
        child: texte.isEmpty
            ? const Icon(AppIcones.profil, color: Colors.white)
            : Text(
                texte,
                style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: Colors.white, letterSpacing: .5),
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
  Widget build(BuildContext context) => CarteNtemo(
    couleurs: CarteNtemo.bleu,
    entete: Text(
      context.tr('Solde total épargné', "Total savings"),
      style: const TextStyle(color: blanc85, fontSize: 13, fontWeight: FontWeight.w500),
    ),
    action: IconButton(
      tooltip: masque
          ? context.tr('Afficher les montants', "Show balances")
          : context.tr('Masquer les montants', "Hide balances"),
      onPressed: onMasquer,
      color: blanc85,
      iconSize: 20,
      visualDensity: VisualDensity.compact,
      icon: Icon(masque ? AppIcones.masquer : AppIcones.voir),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: MontantAnime(
            valeur: total,
            masque: masque,
            style: AppTexte.montant(34, couleur: Colors.white),
          ),
        ),
        vGap(AppSpace.l),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          decoration: BoxDecoration(
            color: Colors.white.withValues(alpha: .13),
            borderRadius: BorderRadius.circular(16),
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
        vGap(AppSpace.m),
        Text(
          mention,
          style: const TextStyle(color: blanc85, fontSize: 11),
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

/// Un geste du quotidien : grande pastille ronde à sa couleur et libellé court. Le premier
/// (Déposer) est plein, les autres teintés.
class _Geste extends StatelessWidget {
  final IconData icone;
  final String libelle;
  final Color couleur;
  final bool principal;
  final VoidCallback onTap;
  const _Geste({
    required this.icone,
    required this.libelle,
    required this.couleur,
    required this.onTap,
    this.principal = false,
  });

  @override
  Widget build(BuildContext context) {
    final sombre = Theme.of(context).brightness == Brightness.dark;
    return Semantics(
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
                  width: 58,
                  height: 58,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: principal ? LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color.lerp(couleur, Colors.white, .2)!, couleur]) : null,
                    color: principal ? null : couleur.withValues(alpha: sombre ? .22 : .11),
                    boxShadow: principal ? [BoxShadow(color: couleur.withValues(alpha: .35), blurRadius: 14, offset: const Offset(0, 6))] : null,
                  ),
                  child: Icon(icone, color: principal ? Colors.white : (sombre ? Color.lerp(couleur, Colors.white, .45) : couleur), size: 25),
                ),
                vGap(AppSpace.s),
                Text(
                  libelle,
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Theme.of(context).colorScheme.onSurface),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Ce qui demande l'attention : bande de couleur à gauche, pastille, deux lignes et une action.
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
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Pression(
      onTap: onTap,
      child: Container(
        decoration: BoxDecoration(
          color: couleur.withValues(alpha: .08),
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: couleur.withValues(alpha: .18)),
        ),
        clipBehavior: Clip.antiAlias,
        child: IntrinsicHeight(
          child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Container(width: 5, color: couleur),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(AppSpace.m, AppSpace.m, AppSpace.m, AppSpace.m),
                child: Row(children: [
                  Container(
                    width: 42,
                    height: 42,
                    decoration: BoxDecoration(color: palette.surface, shape: BoxShape.circle),
                    child: Icon(icone, color: couleur, size: 21),
                  ),
                  const SizedBox(width: AppSpace.m),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(titre, style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14, color: palette.onSurface)),
                      vGap(2),
                      Text(
                        texte,
                        style: TextStyle(fontSize: 12, height: 1.3, color: couleur == AppColors.rouge ? palette.error : palette.onSurfaceVariant),
                      ),
                    ]),
                  ),
                  const SizedBox(width: AppSpace.s),
                  FilledButton(
                    onPressed: onTap,
                    style: FilledButton.styleFrom(
                      minimumSize: const Size(0, 44),
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      backgroundColor: couleur,
                      foregroundColor: Colors.white,
                      elevation: 0,
                      shape: const StadiumBorder(),
                      textStyle: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
                    ),
                    child: Text(action),
                  ),
                ]),
              ),
            ),
          ]),
        ),
      ),
    );
  }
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
        color: const Color(0xFFB45309).withValues(alpha: .08),
        borderRadius: BorderRadius.circular(22),
        child: InkWell(
          borderRadius: BorderRadius.circular(22),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(AppSpace.l),
            child: Row(
              children: [
                Container(
                  width: 46,
                  height: 46,
                  decoration: const BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color(0xFFF5A35C), Color(0xFFB45309)]),
                  ),
                  child: Icon(icone, color: Colors.white, size: 22),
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
                const Icon(AppIcones.suivant, color: Color(0xFFB45309)),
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
/// toutes claires (la seule carte bleue de l'accueil est celle du solde) ; les barres se remplissent
/// à l'affichage.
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
        couleur: const Color(0xFFB45309),
        icone: AppIcones.coffre,
        titre: context.tr('Coffres', 'Vaults'),
        sousTitre: coffres.isEmpty ? context.tr('Aucun coffre', 'No vault yet') : '${coffres.length} · $montant',
        progression: objectifs == 0 ? null : dansObjectifs / objectifs,
        legende: objectifs == 0 ? context.tr('Fixez un objectif', 'Set a goal') : context.tr('des objectifs', 'of goals'),
        onTap: () => ouvrir(const VaultsScreen()),
      ),
      _CarteActivite(
        couleur: AppColors.blue,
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
        couleur: const Color(0xFFAD1457),
        icone: AppIcones.collecte,
        titre: context.tr('Collectes', 'Fundraisers'),
        sousTitre: context.tr('Mariage, deuil, projet…', 'Wedding, funeral, project…'),
        legende: context.tr('Ensemble pour un but', 'Together for a goal'),
        onTap: () => ouvrir(const CollectesScreen()),
      ),
      _CarteActivite(
        couleur: const Color(0xFF6A3FD0),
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
  final Color couleur;
  final IconData icone;
  final String titre;
  final String sousTitre;
  final String legende;
  final double? progression;
  final VoidCallback onTap;
  const _CarteActivite({
    required this.couleur,
    required this.icone,
    required this.titre,
    required this.sousTitre,
    required this.legende,
    required this.onTap,
    this.progression,
  });

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final encre = palette.onSurface;
    final doux = palette.onSurfaceVariant;
    final p = progression?.clamp(0.0, 1.0);
    return Semantics(
      button: true,
      label: '$titre. $sousTitre. ${p == null ? legende : '${(p * 100).round()} % $legende'}',
      excludeSemantics: true,
      onTap: onTap,
      child: Pression(
        onTap: onTap,
        child: Material(
          color: Color.alphaBlend(couleur.withValues(alpha: Theme.of(context).brightness == Brightness.dark ? .12 : .06), palette.surfaceContainerLow),
          borderRadius: BorderRadius.circular(22),
          clipBehavior: Clip.antiAlias,
          child: Ink(
            child: InkWell(
              onTap: onTap,
              child: Padding(
                padding: const EdgeInsets.all(AppSpace.l),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Container(
                      width: 42,
                      height: 42,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color.lerp(couleur, Colors.white, .28)!, couleur]),
                      ),
                      child: Icon(icone, size: 21, color: Colors.white),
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
                    BarreProgression(valeur: p, couleur: couleur, fond: palette.surface, hauteur: 6),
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
