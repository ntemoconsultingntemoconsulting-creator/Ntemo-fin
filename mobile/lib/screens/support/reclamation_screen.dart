import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';

import '../../core/app_icones.dart';
import '../../core/app_theme.dart';
import '../../core/preferences_app.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/carte_ntemo.dart';
import '../../core/widgets/mouvement.dart';
import '../../models/reclamation.dart';
import '../../services/client_service.dart';
import '../../services/reclamations.dart';
import '../../services/regles.dart';
import '../../services/session.dart';
import '../../services/verrou.dart';

/// Une réclamation [SUP-02..05] : où elle en est, le fil des échanges avec le support (messages
/// publics seulement) et la réponse du client, avec des photos si besoin.
class ReclamationScreen extends StatefulWidget {
  final String reclamationId;
  const ReclamationScreen({super.key, required this.reclamationId});

  @override
  State<ReclamationScreen> createState() => _ReclamationScreenState();
}

class _ReclamationScreenState extends State<ReclamationScreen> {
  final _depot = DepotReclamations.instance;
  late final Stream<Reclamation?> _reclamation =
      _depot.mesReclamations().map((l) => l.where((r) => r.id == widget.reclamationId).firstOrNull);
  late final Stream<List<MessageReclamation>> _messages = _depot.messages(widget.reclamationId);
  final _texte = TextEditingController();
  final _pieces = <FichierAJoindre>[];
  var _occupe = false;
  String? _erreur;

  @override
  void dispose() {
    _texte.dispose();
    super.dispose();
  }

  Future<void> _ajouterPhoto() async {
    if (_pieces.length >= piecesMax) return;
    try {
      final x = await Verrou.sortie(() => ImagePicker().pickImage(source: ImageSource.gallery, maxWidth: 1800, maxHeight: 1800, imageQuality: 80));
      if (x == null) return;
      final octets = await x.readAsBytes();
      final type = x.mimeType ?? 'image/jpeg';
      final f = FichierAJoindre(nom: x.name.contains('.') ? x.name : '${x.name}.${type.split('/').last}', type: type, octets: octets);
      final probleme = controlerPieces([f]);
      setState(() {
        _erreur = probleme;
        if (probleme == null) _pieces.add(f);
      });
    } catch (_) {
      setState(() => _erreur = 'Photo indisponible. Autorisez l’accès aux photos dans les réglages.');
    }
  }

  Future<void> _envoyer() async {
    final contenu = _texte.text.trim();
    if (contenu.isEmpty && _pieces.isEmpty) return;
    final fiche = SessionClient.of(context).fiche;
    final nom = '${fiche.prenoms} ${fiche.nom}'.trim();
    setState(() {
      _occupe = true;
      _erreur = null;
    });
    try {
      await _depot.repondre(widget.reclamationId, contenu: contenu, auteurNom: nom.isEmpty ? 'Client' : nom, pieces: List.of(_pieces));
      _texte.clear();
      setState(_pieces.clear);
    } on ErreurApp catch (e) {
      setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  Future<void> _ouvrirPiece(PieceJointe p) async {
    final messager = ScaffoldMessenger.of(context);
    try {
      final lien = await _depot.lienPiece(p.chemin);
      if (!mounted) return;
      if (p.image) {
        await showDialog<void>(
          context: context,
          builder: (c) => Dialog(
            clipBehavior: Clip.antiAlias,
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Flexible(child: InteractiveViewer(child: Image.network(lien, fit: BoxFit.contain))),
              TextButton(onPressed: () => Navigator.pop(c), child: const Text('Fermer')),
            ]),
          ),
        );
      } else {
        // Pas de lecteur de PDF dans l'application : le lien s'ouvre dans le navigateur.
        await Clipboard.setData(ClipboardData(text: lien));
        messager.showSnackBar(const SnackBar(content: Text('Lien du document copié : collez-le dans votre navigateur.')));
      }
    } catch (_) {
      messager.showSnackBar(const SnackBar(content: Text('Document indisponible pour le moment.')));
    }
  }

  @override
  Widget build(BuildContext context) => StreamBuilder<Reclamation?>(
    stream: _reclamation,
    builder: (context, snap) {
      final r = snap.data;
      final titre = context.tr('Réclamation', 'Request');
      if (r == null) {
        return AppPage(
          title: titre,
          child: Center(
            child: snap.connectionState == ConnectionState.waiting
                ? const CircularProgressIndicator()
                : const Padding(
                    padding: EdgeInsets.all(AppSpace.xl),
                    child: EmptyState(icon: AppIcones.conseil, title: 'Réclamation introuvable', message: 'Elle n’est plus disponible.'),
                  ),
          ),
        );
      }
      return AppPage(
        title: titre,
        bottom: r.ouverteAuxMessages ? _composeur() : null,
        child: StreamBuilder<List<MessageReclamation>>(
          stream: _messages,
          builder: (context, m) {
            final messages = m.data ?? const <MessageReclamation>[];
            return ListView(
              reverse: false,
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
              children: [
                Apparition(child: _EnTete(reclamation: r)),
                if (r.attendClient) ...[
                  vGap(AppSpace.m),
                  _Bandeau(
                    icone: AppIcones.attention,
                    couleur: const Color(0xFFB54708),
                    texte: 'Le support attend votre réponse : écrivez-lui ci-dessous.',
                  ),
                ],
                if (!r.ouverteAuxMessages) ...[
                  vGap(AppSpace.m),
                  _Bandeau(
                    icone: AppIcones.cadenas,
                    couleur: AppColors.muted,
                    texte: 'Réclamation clôturée. Pour un nouveau problème, ouvrez une autre réclamation.',
                  ),
                ],
                sectionTitle('Échanges'),
                _Bulle(
                  client: true,
                  auteur: 'Vous',
                  texte: r.description,
                  quand: r.creeLe,
                ),
                for (final x in messages)
                  if (x.evenement != null)
                    _Evenement(message: x)
                  else
                    _Bulle(
                      client: x.duClient,
                      auteur: x.duClient ? 'Vous' : 'Support NTÊMO',
                      texte: x.contenu,
                      quand: x.creeLe,
                      pieces: x.pieces,
                      onPiece: _ouvrirPiece,
                    ),
                if (m.hasError) appErreur('Les échanges n’ont pas pu être chargés.'),
              ],
            );
          },
        ),
      );
    },
  );

  /// Zone de réponse : photos choisies, champ de texte, joindre et envoyer.
  Widget _composeur() {
    final palette = Theme.of(context).colorScheme;
    return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (_erreur != null) appErreur(_erreur),
      if (_pieces.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(bottom: AppSpace.s),
          child: Wrap(spacing: AppSpace.s, children: [
            for (final (i, f) in _pieces.indexed)
              InputChip(
                avatar: const Icon(AppIcones.galerie, size: 16),
                label: Text(f.nom, overflow: TextOverflow.ellipsis),
                onDeleted: _occupe ? null : () => setState(() => _pieces.removeAt(i)),
                deleteButtonTooltipMessage: 'Retirer la photo',
              ),
          ]),
        ),
      Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
        IconButton(
          tooltip: 'Joindre une photo',
          onPressed: _occupe || _pieces.length >= piecesMax ? null : _ajouterPhoto,
          icon: Icon(AppIcones.galerie, color: palette.primary),
        ),
        Expanded(
          child: TextField(
            controller: _texte,
            enabled: !_occupe,
            minLines: 1,
            maxLines: 4,
            maxLength: 4000,
            textCapitalization: TextCapitalization.sentences,
            onChanged: (_) => setState(() {}),
            decoration: appInputDecoration('Écrire au support…'),
          ),
        ),
        const SizedBox(width: AppSpace.s),
        IconButton.filled(
          tooltip: 'Envoyer',
          onPressed: _occupe || (_texte.text.trim().isEmpty && _pieces.isEmpty) ? null : _envoyer,
          icon: _occupe
              ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
              : const Icon(AppIcones.suivant),
        ),
      ]),
    ]);
  }
}

/// En-tête : carte NTÊMO avec le numéro, l'objet, le sujet et le suivi en trois temps.
class _EnTete extends StatelessWidget {
  final Reclamation reclamation;
  const _EnTete({required this.reclamation});

  @override
  Widget build(BuildContext context) {
    final r = reclamation;
    final (_, sujet, icone, _) = categorieReclamation(r.categorie);
    final (statut, _) = r.apparenceStatut;
    final couleurs = switch (r.statut) {
      'RESOLUE' => CarteNtemo.depuis(AppColors.green),
      'REJETEE' => CarteNtemo.rouge,
      'CLOTUREE' => CarteNtemo.ardoise,
      _ => CarteNtemo.bleu,
    };
    final etape = r.etape.index;
    final suivi = ['Envoyée', 'En traitement', r.statut == 'REJETEE' ? 'Non retenue' : 'Résolue'];
    final echeance = r.echeance;
    return CarteNtemo(
      couleurs: couleurs,
      proportions: false,
      entete: EnteteCarte(icone: icone, texte: sujet),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(r.objet, style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w800, height: 1.2)),
        vGap(AppSpace.xs),
        Text('N° ${r.numero}', style: const TextStyle(color: blanc85, fontSize: 12.5, fontWeight: FontWeight.w600, fontFeatures: [FontFeature.tabularFigures()])),
        vGap(AppSpace.s),
        appPill(statut, color: Colors.white, background: Colors.white24),
        vGap(AppSpace.l),
        Semantics(
          label: 'Suivi : ${suivi.take(etape + 1).join(', ')}',
          excludeSemantics: true,
          child: Row(children: [
            for (final (i, e) in suivi.indexed) ...[
              if (i > 0) const SizedBox(width: 6),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  AnimatedContainer(
                    duration: Mouvement.moyen,
                    height: 5,
                    decoration: BoxDecoration(color: i <= etape ? Colors.white : Colors.white30, borderRadius: BorderRadius.circular(3)),
                  ),
                  vGap(6),
                  Text(e,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 11.5, color: i <= etape ? Colors.white : blanc85, fontWeight: i == etape ? FontWeight.w700 : FontWeight.w500)),
                ]),
              ),
            ],
          ]),
        ),
        if (!r.terminee && echeance != null) ...[
          vGap(AppSpace.m),
          Row(children: [
            const Icon(AppIcones.horloge, size: 15, color: Colors.white),
            const SizedBox(width: 6),
            Expanded(
              child: Text('Traitement visé avant le ${jourLisible(echeance)} à ${heureCourte(echeance)}',
                  style: const TextStyle(color: Colors.white, fontSize: 12.5, fontWeight: FontWeight.w500)),
            ),
          ]),
        ],
      ]),
    );
  }
}

class _Bandeau extends StatelessWidget {
  final IconData icone;
  final Color couleur;
  final String texte;
  const _Bandeau({required this.icone, required this.couleur, required this.texte});

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(AppSpace.m),
    decoration: BoxDecoration(
      color: couleur.withValues(alpha: .1),
      borderRadius: BorderRadius.circular(16),
      border: Border.all(color: couleur.withValues(alpha: .25)),
    ),
    child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Icon(icone, size: 18, color: couleur),
      const SizedBox(width: AppSpace.s),
      Expanded(child: Text(texte, style: TextStyle(fontSize: 13, height: 1.4, color: Theme.of(context).colorScheme.onSurface, fontWeight: FontWeight.w500))),
    ]),
  );
}

/// Message du fil : à droite pour le client, à gauche pour le support.
class _Bulle extends StatelessWidget {
  final bool client;
  final String auteur;
  final String texte;
  final DateTime? quand;
  final List<PieceJointe> pieces;
  final ValueChanged<PieceJointe>? onPiece;
  const _Bulle({required this.client, required this.auteur, required this.texte, this.quand, this.pieces = const [], this.onPiece});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final fond = client ? AppColors.blue : palette.surfaceContainerLow;
    final encre = client ? Colors.white : palette.onSurface;
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpace.m),
      child: Align(
        alignment: client ? Alignment.centerRight : Alignment.centerLeft,
        child: ConstrainedBox(
          constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * .8),
          child: Column(crossAxisAlignment: client ? CrossAxisAlignment.end : CrossAxisAlignment.start, children: [
            Padding(
              padding: const EdgeInsets.only(bottom: 4, left: 4, right: 4),
              child: Text(
                '$auteur${quand == null ? '' : ' · ${jourLisible(quand!)} à ${heureCourte(quand!)}'}',
                style: TextStyle(fontSize: 11.5, color: palette.onSurfaceVariant, fontWeight: FontWeight.w600),
              ),
            ),
            Container(
              padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
              decoration: BoxDecoration(
                color: fond,
                borderRadius: BorderRadius.only(
                  topLeft: const Radius.circular(18),
                  topRight: const Radius.circular(18),
                  bottomLeft: Radius.circular(client ? 18 : 4),
                  bottomRight: Radius.circular(client ? 4 : 18),
                ),
              ),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                if (texte.isNotEmpty) Text(texte, style: TextStyle(fontSize: 14, height: 1.4, color: encre)),
                if (pieces.isNotEmpty) ...[
                  if (texte.isNotEmpty) vGap(AppSpace.s),
                  Wrap(spacing: 6, runSpacing: 6, children: [
                    for (final p in pieces)
                      ActionChip(
                        avatar: Icon(p.image ? AppIcones.galerie : AppIcones.document, size: 16),
                        label: Text(p.nom, overflow: TextOverflow.ellipsis),
                        onPressed: onPiece == null ? null : () => onPiece!(p),
                      ),
                  ]),
                ],
              ]),
            ),
          ]),
        ),
      ),
    );
  }
}

/// Changement d'état inscrit au fil (prise en charge, résolution…) : au centre, en discret.
class _Evenement extends StatelessWidget {
  final MessageReclamation message;
  const _Evenement({required this.message});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final (icone, couleur) = switch (message.evenement) {
      'RESOUDRE' => (AppIcones.succesPlein, AppColors.green),
      'REJETER' => (AppIcones.annule, AppColors.rouge),
      'ATTENTE_CLIENT' => (AppIcones.attention, const Color(0xFFB54708)),
      'CLOTURER' => (AppIcones.cadenas, AppColors.muted),
      _ => (AppIcones.info, AppColors.blue),
    };
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpace.m),
      child: Center(
        child: Container(
          padding: const EdgeInsets.fromLTRB(12, 8, 14, 8),
          decoration: BoxDecoration(color: couleur.withValues(alpha: .1), borderRadius: BorderRadius.circular(16)),
          child: Row(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Icon(icone, size: 16, color: couleur),
            const SizedBox(width: 8),
            Flexible(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(message.contenu, style: TextStyle(fontSize: 13, height: 1.35, color: palette.onSurface, fontWeight: FontWeight.w600)),
                if (message.creeLe != null)
                  Text('${jourLisible(message.creeLe!)} à ${heureCourte(message.creeLe!)}', style: TextStyle(fontSize: 11.5, color: palette.onSurfaceVariant)),
              ]),
            ),
          ]),
        ),
      ),
    );
  }
}
