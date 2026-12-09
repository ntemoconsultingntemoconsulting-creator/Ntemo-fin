import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/collecte.dart';
import '../../services/argent_client.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import '../security/clavier_pin.dart';
import 'contribuer_screen.dart';
import 'demande_retrait_screen.dart';

/// Une collecte vue par un membre [COT-02..06] : situation, code à partager, contributions et
/// retraits ; demande de retrait (trésorier), décision (validateur), clôture.
class CollecteDetailScreen extends StatefulWidget {
  final Collecte collecte;

  /// Juste créée : on met en avant le code à partager.
  final bool nouvelle;
  final String? message;

  /// Recharger la collecte à l'ouverture (désactivé dans les tests, sans serveur).
  final bool actualiser;
  const CollecteDetailScreen({super.key, required this.collecte, this.nouvelle = false, this.message, this.actualiser = true});

  @override
  State<CollecteDetailScreen> createState() => _CollecteDetailScreenState();
}

class _CollecteDetailScreenState extends State<CollecteDetailScreen> {
  late Collecte _c = widget.collecte;
  late String? _succes = widget.message ?? (widget.nouvelle ? 'Collecte créée. Partagez son code avec vos proches.' : null);
  String? _erreur;
  bool _occupe = false;

  @override
  void initState() {
    super.initState();
    // La liste d'où l'on vient peut dater (contributions d'autres membres, liste en cours de
    // rechargement) : la fiche se met à jour dès son ouverture.
    if (widget.actualiser && !widget.nouvelle) WidgetsBinding.instance.addPostFrameCallback((_) => _rafraichir());
  }

  Future<void> _rafraichir() async {
    try {
      final l = await ClientService.instance.collectes();
      final c = l.where((x) => x.id == _c.id).firstOrNull;
      if (c != null && mounted) setState(() => _c = c);
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    }
  }

  Future<void> _agir(Future<Collecte> Function() action, String succes) async {
    setState(() {
      _occupe = true;
      _erreur = null;
      _succes = null;
    });
    final argent = ArgentPortee.of(context);
    try {
      final c = await action();
      argent.rafraichir();
      if (mounted) {
        setState(() {
          _c = c;
          _succes = succes;
        });
      }
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  Future<void> _ouvrirPourResultat(Widget page, String succes) async {
    final c = await Navigator.of(context).push<Collecte>(MaterialPageRoute(builder: (_) => page));
    if (c != null && mounted) {
      setState(() {
        _c = c;
        _succes = succes;
        _erreur = null;
      });
    }
  }

  Future<void> _approuver(RetraitCollecte r) async {
    final preuve = await demanderPin(context,
        titre: 'Approuver ${fcfa(r.montant)}', detail: 'Pour ${r.beneficiaire} : « ${r.motif} ». Saisissez votre code PIN pour confirmer.');
    if (preuve == null || !mounted) return;
    await _agir(
      () => ClientService.instance.approuverRetrait(collecteId: _c.id, retraitId: r.id, preuve: preuve),
      'Retrait approuvé.',
    );
  }

  Future<void> _refuser(RetraitCollecte r) async {
    final motif = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Refuser ce retrait ?'),
        content: TextField(controller: motif, autofocus: true, maxLength: 200, decoration: const InputDecoration(labelText: 'Pourquoi ?')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Annuler')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Refuser')),
        ],
      ),
    );
    final texte = motif.text.trim();
    motif.dispose();
    if (ok != true) return;
    await _agir(() => ClientService.instance.refuserRetrait(collecteId: _c.id, retraitId: r.id, motif: texte), 'Retrait refusé : le trésorier est prévenu.');
  }

  Future<void> _cloturer() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Clore la collecte ?'),
        content: const Text('Elle ne recevra plus de contributions. Vous pourrez encore retirer l’argent qui reste, avec l’accord du validateur.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Annuler')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Clore')),
        ],
      ),
    );
    if (ok == true) await _agir(() => ClientService.instance.cloturerCollecte(_c.id), 'Collecte close.');
  }

  String _date(DateTime? d) => d == null ? '' : jourLisible(d);

  Widget _situation() {
    final c = _c;
    final role = switch (c.role) { 'TRESORIER' => 'Vous êtes le trésorier', 'VALIDATEUR' => 'Vous êtes le validateur', _ => 'Vous avez contribué' };
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(color: AppColors.navy, borderRadius: BorderRadius.circular(18)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(child: Text(c.titre, style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w800))),
          appPill(statutsCollecte[c.statut] ?? c.statut, color: Colors.white, background: Colors.white24),
        ]),
        vGap(10),
        Text(c.total != null ? fcfa(c.total!) : fcfa(c.mesContributions),
            style: const TextStyle(color: Colors.white, fontSize: 26, fontWeight: FontWeight.w800)),
        Text(
          c.total != null ? 'collectés${c.objectif != null ? ' sur ${fcfa(c.objectif!)}' : ''} · ${c.nbContributeurs} contributeur${c.nbContributeurs > 1 ? 's' : ''}' : 'donnés par vous (le total n’est pas affiché)',
          style: const TextStyle(color: Colors.white70, fontSize: 11),
        ),
        if (c.progression != null) ...[
          vGap(10),
          ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: LinearProgressIndicator(value: c.progression! / 100, minHeight: 6, color: const Color(0xFF7DDBA3), backgroundColor: Colors.white24),
          ),
        ],
        vGap(10),
        Text(
          '${categoriesCollecte[c.categorie] ?? c.categorie} · $role'
          '${c.dateCloture != null ? ' · clôture le ${_date(c.dateCloture)}' : ''}',
          style: const TextStyle(color: Colors.white70, fontSize: 11),
        ),
      ]),
    );
  }

  Widget _code() => appCard(Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('Code à partager', style: TextStyle(fontSize: 11, color: AppColors.muted)),
            Text(_c.codeInvitation, style: const TextStyle(fontSize: 20, letterSpacing: 3, fontWeight: FontWeight.w800, color: AppColors.navy)),
            const Text('Vos proches le saisissent dans « Contribuer avec un code ».', style: TextStyle(fontSize: 11, color: AppColors.muted)),
          ]),
        ),
        IconButton(
          tooltip: 'Copier le message à partager',
          icon: const Icon(Icons.copy_outlined, color: AppColors.navy),
          onPressed: () async {
            await Clipboard.setData(ClipboardData(
                text: 'Participez à la collecte « ${_c.titre} » sur NTÊMO Fin : ouvrez Collectes > Contribuer avec un code, puis saisissez ${_c.codeInvitation}.'));
            if (mounted) setState(() => _succes = 'Message copié : collez-le dans un SMS ou sur WhatsApp.');
          },
        ),
      ]));

  Widget _aDecider(RetraitCollecte r) => appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text('Retrait à valider', style: TextStyle(fontWeight: FontWeight.w800, color: AppColors.blue)),
        vGap(6),
        infoRow('Montant pour ${r.beneficiaire}', fcfa(r.montant)),
        infoRow('Commission', fcfa(r.commission)),
        infoRow('Motif', r.motif),
        vGap(8),
        Row(children: [
          Expanded(child: OutlinedButton(onPressed: _occupe ? null : () => _refuser(r), child: const Text('Refuser'))),
          const SizedBox(width: 10),
          Expanded(child: FilledButton(onPressed: _occupe ? null : () => _approuver(r), child: const Text('Approuver'))),
        ]),
      ]));

  Widget _retrait(RetraitCollecte r) {
    final couleur = switch (r.statut) {
      'EXECUTE' => AppColors.green,
      'REJETE' => const Color(0xFFB42318),
      _ => AppColors.blue,
    };
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(child: Text('${fcfa(r.montant)} · ${r.motif}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.ink))),
          appPill(statutsRetrait[r.statut] ?? r.statut, color: couleur),
        ]),
        Text(
          '${_date(r.date)} · pour ${r.beneficiaire} · commission ${fcfa(r.commission)}'
          '${r.validations.isEmpty ? '' : ' · validé par ${r.validations.map((v) => v.nom).join(' et ')}'}',
          style: const TextStyle(fontSize: 11, color: AppColors.muted),
        ),
        if (r.motifRejet != null) Text(r.motifRejet!, style: const TextStyle(fontSize: 11, color: Color(0xFFB42318))),
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    final c = _c;
    return AppScrollPage(
      title: 'Collecte',
      onRefresh: _rafraichir,
      bottom: c.ouverte
          ? appButton('Contribuer', onPressed: _occupe ? null : () => _ouvrirPourResultat(ContribuerScreen(collecte: c), 'Merci ! Votre contribution est enregistrée.'))
          : null,
      children: [
        _situation(),
        vGap(12),
        if (_succes != null)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Text(_succes!, style: const TextStyle(color: AppColors.green, fontWeight: FontWeight.w700, fontSize: 12)),
          ),
        appErreur(_erreur),
        if (c.description != null) ...[Text(c.description!, style: const TextStyle(fontSize: 12)), vGap(12)],
        for (final r in c.aDecider) ...[_aDecider(r), vGap(10)],
        if (c.ouverte) ...[_code(), vGap(10)],
        if (c.responsable)
          appCard(Column(children: [
            infoRow('Disponible', fcfa(c.solde ?? 0)),
            infoRow('Trésorier', c.tresorier),
            infoRow('Validateur', c.validateur),
            infoRow('Commission sur les retraits', pourcentage(c.tauxCommission.toDouble())),
            if (c.estTresorier && c.retraitEnCours != null) ...[
              vGap(6),
              Text(
                c.retraitEnCours!.statut == 'VALIDE'
                    ? 'Retrait de ${fcfa(c.retraitEnCours!.montant)} approuvé par le validateur : l’établissement doit encore le valider.'
                    : 'Retrait de ${fcfa(c.retraitEnCours!.montant)} envoyé : ${c.validateur} doit l’approuver.',
                style: const TextStyle(fontSize: 11, color: AppColors.blue, fontWeight: FontWeight.w600),
              ),
            ],
            if (c.peutRetirer) ...[
              vGap(10),
              SizedBox(
                width: double.infinity,
                child: OutlinedButton.icon(
                  onPressed: _occupe ? null : () => _ouvrirPourResultat(DemandeRetraitScreen(collecte: c), 'Demande envoyée à ${c.validateur}.'),
                  icon: const Icon(Icons.north_east, size: 18),
                  label: const Text('Demander un retrait'),
                ),
              ),
            ],
          ]))
        else
          appCard(Column(children: [
            infoRow('Organisée par', c.createurNom),
            infoRow('Vous avez donné', fcfa(c.mesContributions)),
          ])),
        sectionTitle('Retraits'),
        appCard(c.retraits.isEmpty
            ? const Text('Aucun retrait pour l’instant. Chaque retrait est approuvé par le trésorier et le validateur.',
                style: TextStyle(fontSize: 11, color: AppColors.muted))
            : Column(children: [for (final r in c.retraits) _retrait(r)])),
        sectionTitle('Contributions'),
        appCard(c.contributions.isEmpty
            ? const Text('Aucune contribution pour l’instant.', style: TextStyle(fontSize: 11, color: AppColors.muted))
            : Column(children: [
                for (final x in c.contributions)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Row(children: [
                      Expanded(
                        child: Text('${x.moi ? 'Vous' : x.nom}${x.moi && x.anonyme ? ' (anonyme)' : ''}',
                            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.ink)),
                      ),
                      Text('${fcfa(x.montant)} · ${_date(x.date)}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                    ]),
                  ),
              ])),
        if (c.peutCloturer) ...[
          vGap(12),
          TextButton(onPressed: _occupe ? null : _cloturer, child: const Text('Clore la collecte')),
        ],
      ],
    );
  }
}
