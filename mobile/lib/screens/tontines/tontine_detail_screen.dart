import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/tontine.dart';
import '../../services/argent_client.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import '../../services/tontines_suivi.dart';
import '../security/clavier_pin.dart';
import '../../core/app_icones.dart';

const _rouge = AppColors.rouge;
const _orange = Color(0xFFB54708);

String _retards(int n) => '$n retard${n > 1 ? 's' : ''}';

/// Une tontine : code à partager, membres et demandes, garantie, démarrage, cotisations et tours.
class TontineDetailScreen extends StatefulWidget {
  final String tontineId;
  const TontineDetailScreen({super.key, required this.tontineId});
  @override
  State<TontineDetailScreen> createState() => _TontineDetailScreenState();
}

class _TontineDetailScreenState extends State<TontineDetailScreen> {
  bool _occupe = false;
  String? _erreur;
  final _numero = TextEditingController();
  String? _erreurNumero;

  @override
  void dispose() {
    _numero.dispose();
    super.dispose();
  }

  /// Invitation par numéro : la réponse est la même que la personne ait un compte NTÊMO ou non.
  Future<void> _inviter(Tontine t) async {
    final n = normaliserMobile(_numero.text);
    if (n == null) {
      setState(() => _erreurNumero = 'Numéro MTN ou Airtel à 9 chiffres (06…, 05…, 04…).');
      return;
    }
    setState(() => _erreurNumero = null);
    await _agir(() => ClientService.instance.inviterTontine(tontineId: t.id, telephone: n),
        succes: 'Invitation envoyée au ${telephoneLisible(n)}. La personne la verra dans l’application NTÊMO.');
    if (mounted && _erreur == null) _numero.clear();
  }

  Future<void> _annulerInvitation(Tontine t, InvitationEnvoyee i) async {
    if (!await _confirmer('Annuler l’invitation ?', 'Le ${i.telephone} ne verra plus l’invitation à « ${t.nom} ».', 'Annuler l’invitation')) return;
    await _agir(() => ClientService.instance.annulerInvitation(tontineId: t.id, telephone: i.telephone), succes: 'Invitation au ${i.telephone} annulée.');
  }

  /// Lance une action du client ; la tontine renvoyée remplace l'ancienne, le solde est relu.
  /// Confirmation d'une action, en bas de l'écran : visible même quand la page est défilée
  /// (l'action se trouve souvent loin du haut de la page).
  void _annoncer(String message) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(
        duration: const Duration(seconds: 5),
        content: Row(children: [
          const Icon(AppIcones.succes, color: Colors.white, size: 20),
          const SizedBox(width: 10),
          Expanded(child: Text(message)),
        ]),
      ));
  }

  Future<void> _agir(Future<Tontine?> Function() action, {String? succes, bool fermer = false}) async {
    setState(() {
      _occupe = true;
      _erreur = null;
    });
    final suivi = TontinesPortee.of(context);
    final argent = ArgentPortee.of(context);
    final nav = Navigator.of(context);
    try {
      final t = await action();
      if (t != null) suivi.remplacer(t);
      argent.rafraichir();
      if (fermer) {
        await suivi.rafraichir();
        nav.pop();
        return;
      }
      if (mounted && succes != null) _annoncer(succes);
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  /// `grave` : action définitive (exclusion…), bouton en rouge.
  Future<bool> _confirmer(String titre, String texte, String bouton, {bool grave = false}) async =>
      await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
          title: Text(titre),
          content: Text(texte),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Annuler')),
            FilledButton(
              onPressed: () => Navigator.pop(c, true),
              style: grave ? FilledButton.styleFrom(backgroundColor: _rouge) : null,
              child: Text(bouton),
            ),
          ],
        ),
      ) ==
      true;

  Future<void> _verserGarantie(Tontine t) async {
    final m = t.moi!.garantieAVerser;
    if (!await _confirmer('Verser la garantie ?', '${fcfa(m)} passent de votre épargne à la garantie de « ${t.nom} ». '
        'Elle vous sera rendue en fin de cycle, moins les pénalités éventuelles.', 'Verser')) {
      return;
    }
    if (!mounted) return;
    final preuve = await demanderPin(context, titre: 'Garantie de ${fcfa(m)}', detail: 'Saisissez votre code PIN pour confirmer.');
    if (preuve == null) return;
    await _agir(() => ClientService.instance.verserGarantie(t.id, preuve), succes: 'Garantie versée.');
  }

  Future<void> _cotiser(Tontine t) async {
    final c = t.moi!.prochaineCotisation!;
    if (!await _confirmer('Payer la cotisation ?', '${fcfa(t.cotisation)} passent de votre épargne à la tontine « ${t.nom} » '
        'pour le tour ${c.tour} (${jourLisible(c.jour)}).', 'Payer')) {
      return;
    }
    if (!mounted) return;
    final preuve = await demanderPin(context, titre: 'Cotisation de ${fcfa(t.cotisation)}', detail: 'Saisissez votre code PIN pour confirmer.');
    if (preuve == null) return;
    await _agir(() => ClientService.instance.cotiser(t.id, preuve), succes: 'Cotisation du tour ${c.tour} payée. Merci !');
  }

  /// Prélèvement automatique : l'activer vaut accord pour débiter l'épargne à chaque tour, d'où le PIN.
  Future<void> _prelevement(Tontine t, bool actif) async {
    if (!actif) {
      await _agir(() => ClientService.instance.prelevementAuto(tontineId: t.id, actif: false),
          succes: 'Prélèvement automatique coupé : pensez à cotiser vous-même à chaque tour.');
      return;
    }
    if (!await _confirmer(
        'Prélever mes cotisations automatiquement ?',
        'À la date de chaque tour, ${fcfa(t.cotisation)} seront prélevés sur votre épargne pour « ${t.nom} », sans autre confirmation. '
            'La veille, vous recevez un rappel. Si votre épargne ne suffit pas, nous réessayons chaque jour du délai de grâce. '
            'Vous pouvez couper le prélèvement à tout moment.',
        'Activer')) {
      return;
    }
    if (!mounted) return;
    final preuve = await demanderPin(context, titre: 'Prélèvement automatique', detail: 'Saisissez votre code PIN pour donner votre accord.');
    if (preuve == null) return;
    await _agir(() => ClientService.instance.prelevementAuto(tontineId: t.id, actif: true, preuve: preuve),
        succes: 'Prélèvement automatique activé : vos cotisations seront payées à chaque tour.');
  }

  /// Le créateur décide pour un membre qui cumule les retards.
  Future<void> _deciderRetards(Tontine t, ExclusionProposee e, {required bool exclure}) async {
    final ok = exclure
        ? await _confirmer(
            'Exclure ${e.nom} ?',
            '${e.nom} ne cotisera plus et son tour sera retiré du cycle : les cagnottes suivantes seront calculées sans lui. '
                'Les cotisations qu’il a déjà versées restent au groupe ; sa garantie lui sera rendue en fin de cycle, pénalités retenues. '
                'Les membres seront prévenus. Cette décision est définitive.',
            'Exclure',
            grave: true)
        : await _confirmer('Garder ${e.nom} ?', 'On ne vous proposera plus de l’exclure, sauf s’il est de nouveau en retard.', 'Garder');
    if (!ok) return;
    await _agir(() => ClientService.instance.deciderRetards(tontineId: t.id, uid: e.uid, exclure: exclure),
        succes: exclure ? '${e.nom} est exclu de la tontine.' : '${e.nom} reste dans la tontine.');
  }

  Future<void> _demarrer(Tontine t) async {
    final aujourdhui = DateTime.now();
    final debut = DateTime(aujourdhui.year, aujourdhui.month, aujourdhui.day);
    final d = await showDatePicker(
      context: context,
      locale: const Locale('fr'),
      initialDate: debut.add(const Duration(days: 7)),
      firstDate: debut,
      lastDate: debut.add(const Duration(days: 60)),
      helpText: 'Date du premier tour',
    );
    if (d == null || !mounted) return;
    final tirage = t.modeOrdre == 'TIRAGE' ? ' L’ordre de passage sera tiré au sort maintenant.' : '';
    if (!await _confirmer('Démarrer la tontine ?', 'Premier tour le ${jourLisible(d)}, avec ${t.membres.length} membres.$tirage '
        'Les demandes en attente seront refusées et plus personne ne pourra rejoindre.', 'Démarrer')) {
      return;
    }
    await _agir(() => ClientService.instance.demarrerTontine(tontineId: t.id, dateDebut: d), succes: 'La tontine a démarré.');
  }

  Future<void> _quitter(Tontine t) async {
    final (titre, texte, bouton) = t.estCreateur
        ? ('Annuler la tontine ?', 'La tontine sera annulée pour tous les membres et les garanties versées leur seront rendues.', 'Annuler la tontine')
        : t.estMembre
            ? ('Quitter la tontine ?', 'Votre garantie vous sera rendue sur votre épargne.', 'Quitter')
            : ('Retirer votre demande ?', 'Vous pourrez refaire une demande avec le code tant que la tontine n’a pas démarré.', 'Retirer');
    if (!await _confirmer(titre, texte, bouton)) return;
    await _agir(() async {
      await ClientService.instance.quitterTontine(t.id);
      return null;
    }, fermer: true);
  }

  @override
  Widget build(BuildContext context) {
    final suivi = TontinesPortee.of(context);
    final t = suivi.donnees?.tontine(widget.tontineId);
    if (t == null) {
      return AppPage(
        title: 'Tontine',
        child: Center(child: suivi.chargement ? const CircularProgressIndicator() : const Text('Tontine introuvable.')),
      );
    }
    final moi = t.moi;
    final c = moi?.prochaineCotisation;

    Widget? bas;
    if (t.enCours && c != null && c.payable) {
      bas = appButton(_occupe ? 'Paiement…' : 'Payer ma cotisation (${fcfa(t.cotisation)})', onPressed: _occupe ? null : () => _cotiser(t));
    } else if (moi != null && !moi.exclu && moi.garantieAVerser > 0 && (t.enRecrutement || t.enCours)) {
      bas = appButton(_occupe ? 'Versement…' : 'Verser ma garantie (${fcfa(moi.garantieAVerser)})', onPressed: _occupe ? null : () => _verserGarantie(t));
    } else if (t.estCreateur && t.enRecrutement) {
      bas = appButton(_occupe ? 'Démarrage…' : 'Démarrer la tontine', onPressed: _occupe || !t.peutDemarrer ? null : () => _demarrer(t));
    }

    return AppScrollPage(
      title: t.nom,
      onRefresh: suivi.rafraichir,
      bottom: bas,
      children: [
        _entete(t),
        if (_erreur != null) ...[vGap(10), appErreur(_erreur)],
        if (t.demandeEnAttente) ...[
          vGap(10),
          _bandeau('Demande envoyée. ${t.createurNom} doit l’accepter ; vous pourrez ensuite verser votre garantie.', AppColors.blue, AppIcones.enAttente),
        ],
        if (t.enCours && moi != null) ...[vGap(10), _maSituation(t, moi)],
        if (t.enCours && t.estCreateur && (t.exclusionsProposees.isNotEmpty || t.casEmf.isNotEmpty)) ...[
          sectionTitle('Retards répétés'),
          _retardsRepetes(t),
        ],
        if (t.enRecrutement && t.estMembre) ...[vGap(10), _preparation(t)],
        if (t.enRecrutement && t.estCreateur) ...[
          sectionTitle(t.invitations.isEmpty ? 'Inviter par numéro' : 'Invitations (${t.invitations.length})'),
          _invitations(t),
        ],
        if (t.demandes.isNotEmpty) ...[
          sectionTitle('Demandes à valider (${t.demandes.length})'),
          appCard(Column(children: [
            for (final (i, d) in t.demandes.indexed) ...[
              if (i > 0) const Divider(height: 1, color: AppColors.line),
              _demande(t, d),
            ],
          ])),
        ],
        sectionTitle(t.enRecrutement ? 'Membres (${t.membres.length} sur ${t.nbMembres})' : 'Membres et ordre de passage'),
        appCard(Column(children: [
          for (final (i, m) in t.membres.indexed) ...[
            if (i > 0) const Divider(height: 1, color: AppColors.line),
            _membre(t, m),
          ],
        ])),
        if (t.graineTirage != null) ...[
          vGap(4),
          Text('Ordre tiré au sort au démarrage (tirage n° ${t.graineTirage}).', style: const TextStyle(fontSize: 10, color: AppColors.muted)),
        ],
        if (t.tours.isNotEmpty) ...[
          sectionTitle('Calendrier des tours'),
          appCard(Column(children: [
            for (final (i, x) in t.tours.indexed) ...[
              if (i > 0) const Divider(height: 1, color: AppColors.line),
              _tour(t, x),
            ],
          ])),
        ],
        sectionTitle('Règlement'),
        appCard(Column(children: [
          infoRow('Garantie', fcfa(t.garantie)),
          infoRow('Délai de grâce', '${t.delaiGraceJours} jour${t.delaiGraceJours > 1 ? 's' : ''}'),
          infoRow('Pénalité par retard', fcfa(t.penaliteRetard)),
          infoRow('Commission de l’établissement', pourcentage(t.tauxCommission)),
          infoRow('Organisée par', t.createurNom),
        ])),
        if (t.enRecrutement) ...[
          vGap(12),
          Center(
            child: TextButton(
              onPressed: _occupe ? null : () => _quitter(t),
              style: TextButton.styleFrom(foregroundColor: _rouge),
              child: Text(t.estCreateur ? 'Annuler la tontine' : t.estMembre ? 'Quitter la tontine' : 'Retirer ma demande'),
            ),
          ),
        ],
      ],
    );
  }

  /// En-tête : ce que reçoit le bénéficiaire de chaque tour, le rythme et l'avancement du cycle.
  Widget _entete(Tontine t) {
    final double? avancement = t.enCours && t.tourCourant != null
        ? ((t.tourCourant! - 1) / t.nbTours).clamp(0.0, 1.0)
        : t.enRecrutement
            ? (t.membres.length / t.nbMembres).clamp(0.0, 1.0)
            : null;
    final suivi = t.enCours && t.tourCourant != null
        ? 'Tour ${t.tourCourant} sur ${t.nbTours}'
        : t.enRecrutement
            ? '${t.membres.length} membre${t.membres.length > 1 ? 's' : ''} sur ${t.nbMembres}'
            : null;
    return CarteDegrade(
      couleurs: t.enCours
          ? const [Color(0xFF0B5E1F), AppColors.green, Color(0xFF2E9E3A)]
          : t.enRecrutement
              ? const [AppColors.navy, AppColors.blue, Color(0xFF1C6FE0)]
              : const [Color(0xFF3B4357), Color(0xFF5A6478), Color(0xFF7A8396)],
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(color: Colors.white.withValues(alpha: .18), borderRadius: BorderRadius.circular(13)),
            child: const Icon(AppIcones.tontine, color: Colors.white, size: 22),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Organisée par ${t.createurNom}', style: const TextStyle(color: Colors.white70, fontSize: 12)),
              Text(
                '${fcfa(t.cotisation)} · ${frequencesTontine[t.frequence]?.toLowerCase() ?? ''}',
                style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w600),
              ),
            ]),
          ),
          appPill(statutsTontine[t.statut] ?? t.statut, color: Colors.white, background: Colors.white24),
        ]),
        if (t.description != null) ...[vGap(8), Text(t.description!, style: const TextStyle(color: Colors.white70, fontSize: 12))],
        vGap(16),
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: Text(fcfa(t.netParTour), style: const TextStyle(color: Colors.white, fontSize: 30, fontWeight: FontWeight.w800)),
        ),
        Text(
          'reçus à chaque tour par le bénéficiaire (cagnotte de ${fcfa(t.cagnotte)}, moins la commission)',
          style: const TextStyle(color: Colors.white70, fontSize: 12),
        ),
        if (avancement != null && suivi != null) ...[
          vGap(14),
          Row(children: [
            Expanded(
              child: ExcludeSemantics(
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(6),
                  child: LinearProgressIndicator(value: avancement, minHeight: 8, backgroundColor: Colors.white24, color: Colors.white),
                ),
              ),
            ),
            const SizedBox(width: 10),
            Text(suivi, style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w800)),
          ]),
        ],
      ]),
    );
  }

  Widget _bandeau(String texte, Color couleur, IconData icone) => Semantics(
        liveRegion: true,
        child: appCard(
          Row(children: [
            Icon(icone, color: couleur, size: 20),
            const SizedBox(width: 10),
            Expanded(child: Text(texte, style: TextStyle(fontSize: 12, color: couleur, fontWeight: FontWeight.w700))),
          ]),
          color: couleur.withValues(alpha: .08),
        ),
      );

  /// Ce que le membre doit savoir pendant le cycle : prochaine cotisation, son tour, ses retards.
  Widget _maSituation(Tontine t, MaPlace moi) {
    final c = moi.prochaineCotisation;
    final tour = moi.monTour;
    if (moi.exclu) {
      return appCard(
        Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Row(children: [
            Icon(AppIcones.retirerMembre, color: _rouge, size: 20),
            SizedBox(width: 8),
            Expanded(child: Text('Vous êtes exclu de la tontine', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: _rouge))),
          ]),
          vGap(6),
          const Text('Après plusieurs retards, le créateur vous a exclu. Vous ne cotisez plus et vous ne recevrez pas de cagnotte ; '
              'vos cotisations déjà versées restent au groupe.', style: TextStyle(fontSize: 12, color: AppColors.ink)),
          vGap(6),
          infoRow('Ma garantie', fcfa(moi.garantie)),
          Text(
            moi.garantie > moi.penalitesDues
                ? 'Elle vous sera rendue en fin de cycle : ${fcfa(moi.garantie - moi.penalitesDues)}, après retenue des pénalités (${fcfa(moi.penalitesDues)} à ce jour).'
                : 'Votre garantie a servi à couvrir vos retards : il ne reste rien à vous rendre.',
            style: const TextStyle(fontSize: 11, color: AppColors.muted),
          ),
        ]),
        color: _rouge.withValues(alpha: .05),
      );
    }
    final dejaServi = tour?.statut == 'VERSE';
    final seuil = t.nbRetardsAvantExclusion;
    return appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      const Text('Ma situation', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: AppColors.ink)),
      vGap(4),
      if (c == null)
        infoRow('Cotisations', 'À jour pour tout le cycle', valueColor: AppColors.green)
      else ...[
        infoRow('Prochaine cotisation', 'Tour ${c.tour} · ${jourLisible(c.jour)}',
            valueColor: c.statut == 'EN_RETARD' ? _rouge : AppColors.ink),
        if (c.statut == 'EN_RETARD')
          Text('En retard depuis le ${jourLisible(c.limite)} : payez vite pour éviter que votre garantie soit utilisée.',
              style: const TextStyle(fontSize: 11, color: _rouge))
        else if (!c.payable)
          Text('Paiement possible à partir de 7 jours avant la date du tour.', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
      ],
      if (tour != null)
        infoRow('Mon tour', tour.statut == 'VERSE' ? 'Reçu : ${fcfa(tour.net)}' : 'Tour ${tour.numero} · ${jourLisible(tour.date)}',
            valueColor: tour.statut == 'VERSE' ? AppColors.green : AppColors.ink),
      infoRow('Ma garantie', fcfa(moi.garantie)),
      if (moi.garantieAVerser > 0)
        Text('Votre garantie a couvert un retard : reconstituez-la (${fcfa(moi.garantieAVerser)}).',
            style: const TextStyle(fontSize: 11, color: _orange)),
      if (moi.incidents > 0 || moi.penalitesDues > 0)
        infoRow('Retards', '${moi.incidents} · pénalités ${fcfa(moi.penalitesDues)}', valueColor: _orange),
      if (moi.casEmf)
        const Text('Vos retards répétés ont été signalés à votre établissement : régularisez vos cotisations.',
            style: TextStyle(fontSize: 11, color: _rouge, fontWeight: FontWeight.w700))
      else if (!dejaServi && seuil > 1 && moi.incidents == seuil - 1)
        const Text('Attention : encore un retard et le créateur pourra vous exclure du cycle.',
            style: TextStyle(fontSize: 11, color: _rouge, fontWeight: FontWeight.w700))
      else if (!dejaServi && moi.incidents >= seuil && seuil > 0)
        Text('Vous avez ${_retards(seuil)} ou plus : le créateur peut vous exclure du cycle.',
            style: const TextStyle(fontSize: 11, color: _rouge, fontWeight: FontWeight.w700)),
      if (c != null || moi.prelevementAuto) ...[
        const Divider(height: 20, color: AppColors.line),
        _interrupteurPrelevement(t, moi),
      ],
    ]));
  }

  Widget _interrupteurPrelevement(Tontine t, MaPlace moi) => MergeSemantics(
        child: Row(children: [
          const Icon(AppIcones.automatique, size: 20, color: AppColors.blue),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Prélèvement automatique', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.ink)),
              Text(
                moi.prelevementAuto
                    ? 'Vos cotisations sont prélevées sur votre épargne à la date de chaque tour.'
                    : 'Payez vos cotisations sans y penser, à la date de chaque tour.',
                style: const TextStyle(fontSize: 11, color: AppColors.muted),
              ),
            ]),
          ),
          Switch(
            key: const Key('interrupteur-prelevement'),
            value: moi.prelevementAuto,
            onChanged: _occupe ? null : (v) => _prelevement(t, v),
          ),
        ]),
      );

  /// Créateur : membres qui cumulent les retards (exclure ou garder) et cas transmis à l'établissement.
  Widget _retardsRepetes(Tontine t) => appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        for (final (i, e) in t.exclusionsProposees.indexed) ...[
          if (i > 0) const Divider(height: 20, color: AppColors.line),
          Text(e.nom, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13)),
          Text('${_retards(e.incidents)} (le règlement prévoit l’exclusion à partir de ${_retards(t.nbRetardsAvantExclusion)}). '
              'Il n’a pas encore reçu sa cagnotte : vous pouvez l’exclure du cycle ou le garder.',
              style: const TextStyle(fontSize: 11, color: AppColors.muted)),
          vGap(6),
          Row(mainAxisAlignment: MainAxisAlignment.end, children: [
            TextButton(
              onPressed: _occupe ? null : () => _deciderRetards(t, e, exclure: false),
              child: Text('Garder', semanticsLabel: 'Garder ${e.nom}'),
            ),
            const SizedBox(width: 6),
            FilledButton(
              onPressed: _occupe ? null : () => _deciderRetards(t, e, exclure: true),
              style: FilledButton.styleFrom(backgroundColor: _rouge),
              child: Text('Exclure', semanticsLabel: 'Exclure ${e.nom}'),
            ),
          ]),
        ],
        if (t.exclusionsProposees.isNotEmpty && t.casEmf.isNotEmpty) const Divider(height: 20, color: AppColors.line),
        for (final c in t.casEmf)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Icon(AppIcones.etablissement, size: 18, color: _orange),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  '${c.nom} : ${_retards(c.incidents)} après avoir reçu sa cagnotte. On ne peut plus l’exclure ; '
                  'son cas a été transmis à l’établissement${c.le != null ? ' le ${jourLisible(c.le!)}' : ''}.',
                  style: const TextStyle(fontSize: 12, color: AppColors.ink),
                ),
              ),
            ]),
          ),
      ]));

  /// Avant le démarrage : code à partager, garantie, ce qui manque pour démarrer.
  Widget _preparation(Tontine t) {
    final moi = t.moi!;
    final manque = <String>[
      if (t.membres.length < 3) 'au moins 3 membres (${t.membres.length} pour l’instant)',
      if (!t.toutesGarantiesVersees) 'la garantie de chaque membre',
    ];
    return appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (t.codeInvitation != null) ...[
        const Text('Code d’invitation', style: TextStyle(fontSize: 12, color: AppColors.muted)),
        vGap(6),
        Container(
          padding: const EdgeInsets.fromLTRB(16, 6, 6, 6),
          decoration: BoxDecoration(
            color: AppColors.bleuClair,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: AppColors.blue.withValues(alpha: .25)),
          ),
          child: Row(children: [
            Expanded(
              child: Text(t.codeInvitation!,
                  style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800, letterSpacing: 4, color: AppColors.navy)),
            ),
            TextButton.icon(
              icon: const Icon(AppIcones.copier, size: 18),
              label: const Text('Copier'),
              onPressed: () async {
                await Clipboard.setData(ClipboardData(text: 'Rejoins ma tontine « ${t.nom} » sur NTÊMO avec le code ${t.codeInvitation}'));
                if (mounted) _annoncer('Invitation copiée : collez-la dans un SMS ou WhatsApp.');
              },
            ),
          ]),
        ),
        vGap(6),
        Text(t.estCreateur
                ? 'Vous pouvez aussi partager ce code : chaque demande reçue par code attend votre accord.'
                : 'Partagez ce code avec vos proches : ${t.createurNom} accepte chaque demande.',
            style: TextStyle(fontSize: 12, color: AppColors.muted)),
        const Divider(height: 24, color: AppColors.line),
      ],
      infoRow('Ma garantie', moi.garantieAVerser > 0 ? 'À verser : ${fcfa(moi.garantieAVerser)}' : 'Versée (${fcfa(moi.garantie)})',
          valueColor: moi.garantieAVerser > 0 ? _orange : AppColors.green),
      if (manque.isNotEmpty)
        Text('Pour démarrer, il faut ${manque.join(' et ')}.', style: const TextStyle(fontSize: 11, color: AppColors.muted))
      else if (t.estCreateur)
        const Text('Tout est prêt : choisissez la date du premier tour pour démarrer.', style: TextStyle(fontSize: 11, color: AppColors.green))
      else
        Text('Tout est prêt : ${t.createurNom} peut démarrer la tontine.', style: const TextStyle(fontSize: 11, color: AppColors.green)),
    ]));
  }

  /// Le créateur invite par numéro de téléphone et suit les invitations sans réponse.
  Widget _invitations(Tontine t) {
    final complete = t.membres.length >= t.nbMembres;
    return appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (complete)
        const Text('La tontine est complète : vous ne pouvez plus inviter.', style: TextStyle(fontSize: 12, color: AppColors.muted))
      else ...[
        ExcludeSemantics(child: appLabel('Numéro de la personne')),
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(
            // Pas de MergeSemantics : le préfixe +242 a son propre nœud, qui ne se fusionne pas.
            child: Semantics(
              label: 'Numéro de la personne à inviter',
              child: TextField(
                key: const Key('champ-numero-invitation'),
                controller: _numero,
                keyboardType: TextInputType.phone,
                inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[\d ]')), LengthLimitingTextInputFormatter(13)],
                decoration: appInputDecoration('Ex. : 06 123 45 67').copyWith(prefixText: '+242 ', errorText: _erreurNumero, errorMaxLines: 2),
                onChanged: (_) {
                  if (_erreurNumero != null) setState(() => _erreurNumero = null);
                },
                onSubmitted: (_) => _occupe ? null : _inviter(t),
              ),
            ),
          ),
          const SizedBox(width: 8),
          SizedBox(
            height: 54,
            child: FilledButton(
              onPressed: _occupe ? null : () => _inviter(t),
              style: FilledButton.styleFrom(shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16))),
              child: const Text('Inviter'),
            ),
          ),
        ]),
        vGap(6),
        const Text('La personne voit l’invitation dans son application, lit le règlement et devient membre en acceptant. '
            'Elle doit être cliente de votre établissement.', style: TextStyle(fontSize: 11, color: AppColors.muted)),
      ],
      if (t.invitations.isNotEmpty) ...[
        const Divider(height: 24, color: AppColors.line),
        const Text('En attente de réponse', style: TextStyle(fontSize: 12, color: AppColors.muted)),
        for (final i in t.invitations)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Row(children: [
              const Icon(AppIcones.horloge, size: 18, color: AppColors.blue),
              const SizedBox(width: 8),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(i.telephone, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                  if (i.inviteLe != null) Text('Invité le ${jourLisible(i.inviteLe!)}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                ]),
              ),
              TextButton(
                onPressed: _occupe ? null : () => _annulerInvitation(t, i),
                style: TextButton.styleFrom(foregroundColor: _rouge),
                child: Text('Annuler', semanticsLabel: 'Annuler l’invitation au ${i.telephone}'),
              ),
            ]),
          ),
      ],
    ]));
  }

  Widget _demande(Tontine t, DemandeTontine d) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(d.nom, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
              Text(d.telephone, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
            ]),
          ),
          TextButton(
            onPressed: _occupe ? null : () => _agir(() => ClientService.instance.deciderMembre(tontineId: t.id, uid: d.uid, accepter: false), succes: 'Demande de ${d.nom} refusée.'),
            style: TextButton.styleFrom(foregroundColor: _rouge),
            child: Text('Refuser', semanticsLabel: 'Refuser ${d.nom}'),
          ),
          FilledButton(
            onPressed: _occupe || t.membres.length >= t.nbMembres
                ? null
                : () => _agir(() => ClientService.instance.deciderMembre(tontineId: t.id, uid: d.uid, accepter: true), succes: '${d.nom} fait partie de la tontine.'),
            child: Text('Accepter', semanticsLabel: 'Accepter ${d.nom}'),
          ),
        ]),
      );

  Widget _membre(Tontine t, MembreTontine m) {
    final (etat, couleur) = m.exclu
        ? ('Exclu', AppColors.muted)
        : t.enRecrutement
            ? (m.garantieVersee ? ('Garantie versée', AppColors.green) : ('Garantie attendue', _orange))
            : switch (m.cotisationTourCourant) {
                'PAYEE' || 'PAYEE_EN_RETARD' => ('A cotisé', AppColors.green),
                'COUVERTE_GARANTIE' => ('Couvert par la garantie', _orange),
                'EN_RETARD' => ('En retard', _rouge),
                'A_PAYER' => ('À payer', AppColors.blue),
                _ => ('', AppColors.muted),
              };
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(children: [
        CircleAvatar(
          radius: 15,
          backgroundColor: m.estMoi ? AppColors.blue : AppColors.bleuClair,
          child: Text('${m.rang}', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: m.estMoi ? Colors.white : AppColors.navy)),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Text('${m.nom}${m.estMoi ? ' (moi)' : ''}${m.estCreateur ? ' · créateur' : ''}',
              style: TextStyle(
                fontSize: 13,
                fontWeight: m.estMoi ? FontWeight.w800 : FontWeight.w600,
                color: m.exclu ? AppColors.muted : null,
                decoration: m.exclu ? TextDecoration.lineThrough : null,
              )),
        ),
        if (etat.isNotEmpty) appPill(etat, color: couleur),
      ]),
    );
  }

  Widget _tour(Tontine t, TourTontine x) {
    final (etat, couleur) = switch (x.statut) {
      'VERSE' => ('Versé', AppColors.green),
      'COMPLET' => ('Complet', AppColors.green),
      'EN_COLLECTE' => ('${fcfa(x.collecte)} réunis', AppColors.blue),
      'EN_DEFAUT' => ('Cotisations manquantes', _rouge),
      _ => ('À venir', AppColors.muted),
    };
    final courant = x.numero == t.tourCourant;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(children: [
        SizedBox(
          width: 52,
          child: Text('Tour ${x.numero}', style: TextStyle(fontSize: 12, fontWeight: courant ? FontWeight.w800 : FontWeight.w600, color: AppColors.navy)),
        ),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${x.beneficiaire}${x.estMoi ? ' (moi)' : ''}', style: TextStyle(fontSize: 13, fontWeight: x.estMoi ? FontWeight.w800 : FontWeight.w600)),
            Text(jourLisible(x.date), style: const TextStyle(fontSize: 11, color: AppColors.muted)),
          ]),
        ),
        appPill(etat, color: couleur),
      ]),
    );
  }
}
