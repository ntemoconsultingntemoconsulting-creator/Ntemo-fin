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
import '../notifications/notifications_screen.dart';
import '../tontines/invitation_tontine_screen.dart';
import '../tontines/tontine_detail_screen.dart';
import '../../services/tontines_suivi.dart';
import '../identity/identity_screen.dart';
import '../../services/session.dart';
import '../../core/app_icones.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

/// Accueil : le solde d'abord, les quatre gestes du quotidien, puis seulement ce qui demande
/// l'attention du client (identité, invitations, cotisation). Ce qui est vide ne s'affiche pas.
class _HomeScreenState extends State<HomeScreen> {
  /// Montants masqués (dans un lieu public, par exemple). Le choix vaut pour la session.
  bool _masque = false;

  void _open(BuildContext context, Widget page) => Navigator.push(context, MaterialPageRoute(builder: (_) => page));

  @override
  Widget build(BuildContext context) {
    final session = SessionClient.of(context);
    final f = session.fiche;
    final argent = ArgentPortee.of(context);
    final c = argent.compte;
    final ouvert = c?.ouvert == true;
    var rang = 0;
    Widget bloc(Widget enfant) => Apparition(rang: rang++, child: enfant);

    final attention = <Widget>[
      if (f.niveauKyc < 2) _bandeauIdentite(context, session),
      ..._invitations(context),
      ?_prochaineCotisation(context),
    ];
    final coffres = c?.listeCoffres ?? const <CoffreClient>[];

    return Scaffold(
      body: RefreshIndicator(
        onRefresh: argent.rafraichir,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(AppSpace.page, AppSpace.l, AppSpace.page, AppSpace.xxl),
          children: [
            bloc(Row(
              children: [
                _Initiales(prenoms: f.prenoms, nom: f.nom),
                const SizedBox(width: AppSpace.m),
                Expanded(
                  child: Semantics(
                    label: 'Bonjour ${f.prenoms.split(' ').first}',
                    excludeSemantics: true,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text('Bonjour', style: TextStyle(fontSize: 13, color: AppColors.muted)),
                        Text(
                          f.prenoms.split(' ').first,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 21, color: AppColors.ink, fontWeight: FontWeight.w800, letterSpacing: -.4),
                        ),
                      ],
                    ),
                  ),
                ),
                const ClocheNotifications(),
              ],
            )),
            vGap(AppSpace.l),
            bloc(_CarteSolde(
              total: ouvert ? c!.total : null,
              disponible: ouvert ? c!.solde : null,
              coffres: ouvert ? c!.coffres : null,
              masque: _masque,
              onMasquer: () => setState(() => _masque = !_masque),
              mention: f.numeroCompte == null
                  ? 'Fonds détenus par votre établissement financier.'
                  : 'Compte d’épargne n° ${f.numeroCompte}, détenu par votre établissement.',
            )),
            vGap(AppSpace.xl),
            bloc(Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                _Geste(icone: AppIcones.depot, libelle: 'Déposer', principal: true, onTap: () => _open(context, const SaveScreen())),
                _Geste(icone: AppIcones.retrait, libelle: 'Retirer', onTap: () => _open(context, const WithdrawScreen())),
                _Geste(icone: AppIcones.epargner, libelle: 'Épargner', onTap: () => _open(context, const EpargnerScreen())),
                _Geste(icone: AppIcones.historique, libelle: 'Historique', onTap: () => _open(context, const HistoriqueScreen())),
              ],
            )),
            for (final a in attention) ...[vGap(AppSpace.m), bloc(a)],
            if (argent.erreur != null) ...[vGap(AppSpace.m), appErreur(argent.erreur)],
            if (ouvert && c!.operations.isNotEmpty) ...[
              bloc(sectionTitle('Dernières opérations', action: 'Tout voir', onAction: () => _open(context, const HistoriqueScreen()))),
              bloc(appCard(
                Column(
                  children: [
                    for (final (i, op) in c.operations.take(3).indexed) ...[
                      if (i > 0) const Divider(height: 1, color: AppColors.line),
                      LigneOperation(op: op),
                    ],
                  ],
                ),
                padding: const EdgeInsets.symmetric(horizontal: AppSpace.l, vertical: AppSpace.s),
              )),
            ],
            if (coffres.isNotEmpty) ...[
              bloc(sectionTitle('Mes coffres', action: 'Tout voir', onAction: () => _open(context, const VaultsScreen()))),
              bloc(SizedBox(
                height: 148,
                child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  clipBehavior: Clip.none,
                  itemCount: coffres.length,
                  separatorBuilder: (_, _) => const SizedBox(width: AppSpace.m),
                  itemBuilder: (_, i) => _CoffreMini(
                    coffre: coffres[i],
                    masque: _masque,
                    onTap: () => _open(context, CoffreScreen(coffreId: coffres[i].id)),
                  ),
                ),
              )),
            ] else if (ouvert) ...[
              vGap(AppSpace.xl),
              bloc(_Suggestion(
                icone: AppIcones.coffre,
                titre: 'Créez votre premier coffre',
                texte: 'Mettez de côté pour un projet : maison, études, voyage…',
                onTap: () => _open(context, const VaultsScreen()),
              )),
            ],
          ],
        ),
      ),
    );
  }

  /// Invitations à des tontines reçues par numéro : en évidence, juste sous les gestes.
  List<Widget> _invitations(BuildContext context) {
    final invitations = TontinesPortee.maybeOf(context)?.donnees?.invitations ?? const [];
    if (invitations.isEmpty) return const [];
    return [
      Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        sectionTitle(invitations.length == 1 ? 'Invitation à une tontine' : 'Invitations à des tontines (${invitations.length})'),
        for (final i in invitations.take(2)) CarteInvitation(invitation: i, onTap: () => _open(context, InvitationTontineScreen(invitation: i))),
        if (invitations.length > 2)
          Text('Et ${invitations.length - 2} autre${invitations.length > 3 ? 's' : ''} dans l’onglet Tontines.',
              style: const TextStyle(fontSize: 12, color: AppColors.muted)),
      ]),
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
      texte: enRetard ? 'Tour ${p.cotisation.tour} en retard : payez au plus vite.' : 'Cotisation du tour ${p.cotisation.tour} · ${_quand(p.cotisation.jour)}',
      action: p.cotisation.payable ? 'Payer' : 'Voir',
      onTap: () => _open(context, TontineDetailScreen(tontineId: p.tontine.id)),
    );
  }

  /// « aujourd'hui », « demain », « dans 3 jours », puis la date.
  static String _quand(DateTime jour) {
    final n = DateTime.now();
    final ecart = DateTime(jour.year, jour.month, jour.day).difference(DateTime(n.year, n.month, n.day)).inDays;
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
        ? ('Dossier en cours d’examen', 'Votre établissement vérifie votre identité.', 'Voir')
        : d != null && d.statut == 'A_COMPLETER'
        ? ('Dossier à compléter', d.motif ?? 'Votre établissement demande un complément.', 'Compléter')
        : d != null && d.statut == 'REFUSE'
        ? ('Dossier refusé', d.motif ?? 'Envoyez un nouveau dossier.', 'Recommencer')
        : ('Ouvrez votre compte d’épargne', 'Choisissez votre établissement, puis envoyez votre pièce d’identité et un selfie.', 'Ouvrir');
    return _Rappel(
      icone: AppIcones.identite,
      couleur: AppColors.blue,
      titre: titre,
      texte: texte,
      action: action,
      onTap: () => _open(context, const IdentityScreen()),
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
    String premiere(String t) => t.trim().isEmpty ? '' : t.trim()[0].toUpperCase();
    final texte = '${premiere(prenoms)}${premiere(nom)}';
    return ExcludeSemantics(
      child: Container(
        width: 46,
        height: 46,
        alignment: Alignment.center,
        decoration: const BoxDecoration(color: AppColors.bleuClair, shape: BoxShape.circle),
        child: Text(texte, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: AppColors.blue)),
      ),
    );
  }
}

/// Carte du solde : le total en grand, le détail en retrait, l'œil pour masquer les montants.
class _CarteSolde extends StatelessWidget {
  final int? total;
  final int? disponible;
  final int? coffres;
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
  Widget build(BuildContext context) => Container(
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(28),
      gradient: const LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [AppColors.navy, AppColors.blue, Color(0xFF2E74E6)],
        stops: [0, .55, 1],
      ),
      boxShadow: const [BoxShadow(color: Color(0x47003DA5), blurRadius: 32, offset: Offset(0, 14))],
    ),
    clipBehavior: Clip.antiAlias,
    child: Stack(
      children: [
        Positioned(right: -60, top: -70, child: _cercle(200, .08)),
        Positioned(left: -30, bottom: -90, child: _cercle(160, .05)),
        Padding(
          padding: const EdgeInsets.fromLTRB(22, 14, 10, 20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const Expanded(child: Text('Solde total épargné', style: TextStyle(color: Colors.white70, fontSize: 13, fontWeight: FontWeight.w500))),
                  IconButton(
                    tooltip: masque ? 'Afficher les montants' : 'Masquer les montants',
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
                child: MontantAnime(valeur: total, masque: masque, style: AppTexte.montant(36, couleur: Colors.white)),
              ),
              vGap(AppSpace.l),
              Padding(
                padding: const EdgeInsets.only(right: 12),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                  decoration: BoxDecoration(color: Colors.white.withValues(alpha: .12), borderRadius: BorderRadius.circular(18)),
                  child: Row(
                    children: [
                      Expanded(child: _Detail(libelle: 'Disponible', valeur: disponible, masque: masque)),
                      Container(width: 1, height: 30, color: Colors.white24),
                      const SizedBox(width: 14),
                      Expanded(child: _Detail(libelle: 'Dans les coffres', valeur: coffres, masque: masque)),
                    ],
                  ),
                ),
              ),
              vGap(AppSpace.m),
              Padding(
                padding: const EdgeInsets.only(right: 12),
                child: Text(mention, style: const TextStyle(color: Colors.white60, fontSize: 11)),
              ),
            ],
          ),
        ),
      ],
    ),
  );

  static Widget _cercle(double taille, double opacite) => Container(
    width: taille,
    height: taille,
    decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: opacite)),
  );
}

class _Detail extends StatelessWidget {
  final String libelle;
  final int? valeur;
  final bool masque;
  const _Detail({required this.libelle, required this.valeur, required this.masque});
  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(libelle, style: const TextStyle(color: Colors.white70, fontSize: 12)),
      vGap(2),
      FittedBox(
        fit: BoxFit.scaleDown,
        alignment: Alignment.centerLeft,
        child: MontantAnime(valeur: valeur, masque: masque, style: AppTexte.montant(16, couleur: Colors.white)),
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
  const _Geste({required this.icone, required this.libelle, required this.onTap, this.principal = false});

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
          width: 76,
          child: Column(
            children: [
              Container(
                width: 58,
                height: 58,
                decoration: BoxDecoration(
                  color: principal ? AppColors.blue : Colors.white,
                  borderRadius: BorderRadius.circular(20),
                  boxShadow: principal ? const [BoxShadow(color: Color(0x4D1554C0), blurRadius: 18, offset: Offset(0, 8))] : AppOmbres.legere,
                ),
                child: Icon(icone, color: principal ? Colors.white : AppColors.blue, size: 24),
              ),
              vGap(AppSpace.s),
              Text(libelle, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.ink)),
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
  const _Rappel({required this.icone, required this.couleur, required this.titre, required this.texte, required this.action, required this.onTap});

  @override
  Widget build(BuildContext context) => appCard(
    Row(
      children: [
        Container(
          width: 44,
          height: 44,
          decoration: BoxDecoration(color: couleur.withValues(alpha: .1), borderRadius: BorderRadius.circular(14)),
          child: Icon(icone, color: couleur, size: 22),
        ),
        const SizedBox(width: AppSpace.m),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(titre, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14, color: AppColors.ink)),
              vGap(2),
              Text(texte, style: TextStyle(fontSize: 12, color: couleur == AppColors.rouge ? AppColors.rouge : AppColors.muted, height: 1.3)),
            ],
          ),
        ),
        const SizedBox(width: AppSpace.s),
        FilledButton(
          onPressed: onTap,
          style: FilledButton.styleFrom(
            minimumSize: const Size(0, 38),
            padding: const EdgeInsets.symmetric(horizontal: 16),
            backgroundColor: couleur.withValues(alpha: .1),
            foregroundColor: couleur,
            elevation: 0,
            textStyle: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
          ),
          child: Text(action),
        ),
      ],
    ),
    padding: const EdgeInsets.fromLTRB(AppSpace.l, AppSpace.m, AppSpace.m, AppSpace.m),
  );
}

/// Suggestion discrète (pas d'état vide envahissant) : une ligne, un chevron.
class _Suggestion extends StatelessWidget {
  final IconData icone;
  final String titre;
  final String texte;
  final VoidCallback onTap;
  const _Suggestion({required this.icone, required this.titre, required this.texte, required this.onTap});

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: '$titre. $texte',
    excludeSemantics: true,
    onTap: onTap,
    child: Pression(
      onTap: onTap,
      child: Material(
        color: AppColors.vertClair,
        borderRadius: BorderRadius.circular(22),
        child: InkWell(
          borderRadius: BorderRadius.circular(22),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(AppSpace.l),
            child: Row(
              children: [
                Icon(icone, color: AppColors.green, size: 26),
                const SizedBox(width: AppSpace.m),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(titre, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14, color: AppColors.ink)),
                      vGap(2),
                      Text(texte, style: const TextStyle(fontSize: 12, color: AppColors.muted)),
                    ],
                  ),
                ),
                const Icon(AppIcones.suivant, color: AppColors.green),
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
  const _CoffreMini({required this.coffre, required this.masque, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final k = coffre;
    final p = k.progression;
    final couleur = k.objectifAtteint ? vertReussite : couleurCoffre(k.categorie);
    final montant = masque ? '••••• FCFA' : fcfa(k.solde);
    return Semantics(
      button: true,
      label: '${k.nom}, $montant${p != null ? ', ${(p * 100).round()} % de l’objectif' : ''}',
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
                  Text(k.nom, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.muted)),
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
                    Text(k.bloque && !k.libre ? 'Bloqué' : 'Libre', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: AppColors.discret)),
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
