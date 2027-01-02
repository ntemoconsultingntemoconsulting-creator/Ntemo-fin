import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../../core/app_icones.dart';
import '../../core/app_theme.dart';
import '../../core/preferences_app.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../models/argent.dart';
import '../../models/reclamation.dart';
import '../../services/argent_client.dart';
import '../../services/client_service.dart';
import '../../services/reclamations.dart';
import '../../services/regles.dart';
import '../../services/session.dart';
import '../../services/tontines_suivi.dart';
import '../../services/verrou.dart';
import 'reclamation_screen.dart';

/// Nouvelle réclamation [SUP-02] : le sujet, les détails (opération ou tontine concernée), des
/// photos si besoin. Envoyée au support NTÊMO, qui la traite dans le portail.
class NouvelleReclamationScreen extends StatefulWidget {
  /// Sujet choisi d'avance (depuis un reçu : OPERATION ; depuis une tontine : TONTINE_LITIGE).
  final String? categorie;
  final OperationClient? operation;
  final String? tontineId;
  const NouvelleReclamationScreen({super.key, this.categorie, this.operation, this.tontineId});

  @override
  State<NouvelleReclamationScreen> createState() => _NouvelleReclamationScreenState();
}

class _NouvelleReclamationScreenState extends State<NouvelleReclamationScreen> {
  final _form = GlobalKey<FormState>();
  late String _categorie = widget.categorie ?? '';
  late String? _operationId = widget.operation?.id;
  late String? _tontineId = widget.tontineId;
  late final _objet = TextEditingController(text: widget.operation == null ? '' : 'Problème avec : ${widget.operation!.libelle}');
  final _description = TextEditingController();
  final _pieces = <FichierAJoindre>[];
  var _occupe = false;
  String? _erreur;

  @override
  void dispose() {
    _objet.dispose();
    _description.dispose();
    super.dispose();
  }

  Future<void> _ajouterPhoto() async {
    if (_pieces.length >= piecesMax) return;
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      showDragHandle: true,
      builder: (c) => SafeArea(
        child: Wrap(children: [
          ListTile(leading: const Icon(AppIcones.galerie), title: const Text('Choisir dans la galerie'), onTap: () => Navigator.pop(c, ImageSource.gallery)),
          if (!kIsWeb)
            ListTile(leading: const Icon(AppIcones.camera), title: const Text('Prendre une photo'), onTap: () => Navigator.pop(c, ImageSource.camera)),
        ]),
      ),
    );
    if (source == null || !mounted) return;
    try {
      // La galerie est une autre application : le temps passé à choisir n'est pas de l'inactivité.
      final x = await Verrou.sortie(() => ImagePicker().pickImage(source: source, maxWidth: 1800, maxHeight: 1800, imageQuality: 80));
      if (x == null) return;
      final octets = await x.readAsBytes();
      final type = x.mimeType ?? 'image/jpeg';
      final nom = x.name.contains('.') ? x.name : '${x.name}.${type.split('/').last}';
      final f = FichierAJoindre(nom: nom, type: type, octets: octets);
      final probleme = controlerPieces([f]);
      setState(() {
        _erreur = probleme;
        if (probleme == null) _pieces.add(f);
      });
    } catch (_) {
      setState(() => _erreur = 'Photo indisponible. Autorisez l’accès aux photos ou à la caméra dans les réglages.');
    }
  }

  Future<void> _envoyer() async {
    setState(() => _erreur = null);
    if (_categorie.isEmpty) {
      setState(() => _erreur = 'Choisissez le sujet de votre réclamation.');
      return;
    }
    if (!_form.currentState!.validate()) return;
    final fiche = SessionClient.of(context).fiche;
    final nav = Navigator.of(context);
    final messager = ScaffoldMessenger.of(context);
    setState(() => _occupe = true);
    try {
      final id = await DepotReclamations.instance.creer(
        NouvelleReclamation(
          categorie: _categorie,
          objet: _objet.text,
          description: _description.text,
          referenceOperation: _categorie == 'OPERATION' ? _operationId : null,
          tontineId: _categorie == 'TONTINE_LITIGE' ? _tontineId : null,
          pieces: List.of(_pieces),
        ),
        fiche,
      );
      messager.showSnackBar(const SnackBar(content: Text('Réclamation envoyée au support NTÊMO.')));
      nav.pushReplacement(MaterialPageRoute(builder: (_) => ReclamationScreen(reclamationId: id)));
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final fiche = SessionClient.of(context).fiche;
    final operations = ArgentPortee.maybeOf(context)?.compte?.operations ?? const <OperationClient>[];
    final tontines = TontinesPortee.maybeOf(context)?.donnees?.tontines ?? const [];
    return AppPage(
      title: context.tr('Nouvelle réclamation', 'New request'),
      child: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          children: [
            if (fiche.emfId.isEmpty) ...[
              const EncadreInfo(
                icone: AppIcones.etablissement,
                texte: 'Choisissez d’abord votre établissement dans « Vérification d’identité » : '
                    'c’est lui qui tient votre compte, et votre réclamation lui est rattachée.',
              ),
              vGap(AppSpace.l),
            ],
            SectionNumerotee(
              numero: 1,
              titre: 'Le sujet',
              aide: 'Il oriente votre réclamation vers la bonne personne.',
              couleur: _categorie.isEmpty ? AppColors.blue : AppColors.green,
              children: [
                GrilleChoix(
                  choix: categoriesReclamation,
                  choisi: _categorie,
                  onChoix: _occupe ? (_) {} : (c) => setState(() {
                    _categorie = c;
                    _erreur = null;
                  }),
                ),
              ],
            ),
            vGap(AppSpace.l),
            SectionNumerotee(
              numero: 2,
              titre: 'Les détails',
              aide: 'Dites ce qui s’est passé, quand, et ce que vous attendez.',
              children: [
                if (_categorie == 'OPERATION' && operations.isNotEmpty) ...[
                  appLabel('Opération concernée (facultatif)'),
                  for (final op in operations.take(5)) ...[
                    _ChoixLigne(
                      titre: op.libelle,
                      detail: '${jourLisible(op.date)} · ${fcfa(op.effet.abs())}',
                      choisi: _operationId == op.id,
                      onTap: _occupe ? null : () => setState(() => _operationId = _operationId == op.id ? null : op.id),
                    ),
                    vGap(AppSpace.s),
                  ],
                  vGap(AppSpace.s),
                ],
                if (_categorie == 'TONTINE_LITIGE' && tontines.isNotEmpty) ...[
                  appLabel('Tontine concernée (facultatif)'),
                  for (final t in tontines) ...[
                    _ChoixLigne(
                      titre: t.nom,
                      detail: 'Tontine',
                      choisi: _tontineId == t.id,
                      onTap: _occupe ? null : () => setState(() => _tontineId = _tontineId == t.id ? null : t.id),
                    ),
                    vGap(AppSpace.s),
                  ],
                  vGap(AppSpace.s),
                ],
                appTextField(
                  'Objet',
                  controller: _objet,
                  hint: 'Ex. : dépôt non reçu sur mon épargne',
                  capitalization: TextCapitalization.sentences,
                  maxLength: 150,
                  enabled: !_occupe,
                  validator: (v) => (v ?? '').trim().length < 3 ? 'Indiquez l’objet en quelques mots.' : null,
                ),
                MergeSemantics(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    appLabel('Description'),
                    TextFormField(
                      controller: _description,
                      enabled: !_occupe,
                      minLines: 4,
                      maxLines: 8,
                      maxLength: 4000,
                      textCapitalization: TextCapitalization.sentences,
                      decoration: appInputDecoration('Décrivez le problème…'),
                      validator: (v) => (v ?? '').trim().length < 10 ? 'Décrivez le problème (10 caractères au moins).' : null,
                    ),
                  ]),
                ),
              ],
            ),
            vGap(AppSpace.l),
            SectionNumerotee(
              numero: 3,
              titre: 'Photos (facultatif)',
              aide: 'Une capture d’écran ou un SMS de l’opérateur aide à traiter plus vite. $piecesMax au plus.',
              children: [
                Wrap(spacing: AppSpace.s, runSpacing: AppSpace.s, children: [
                  for (final (i, f) in _pieces.indexed) _Vignette(fichier: f, onRetirer: _occupe ? null : () => setState(() => _pieces.removeAt(i))),
                  if (_pieces.length < piecesMax)
                    Semantics(
                      button: true,
                      label: 'Ajouter une photo',
                      excludeSemantics: true,
                      child: InkWell(
                        onTap: _occupe ? null : _ajouterPhoto,
                        borderRadius: BorderRadius.circular(14),
                        child: Container(
                          width: 84,
                          height: 84,
                          decoration: BoxDecoration(
                            color: palette.surface,
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(color: palette.outlineVariant),
                          ),
                          child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                            Icon(AppIcones.camera, color: palette.primary, size: 22),
                            const SizedBox(height: 4),
                            Text('Ajouter', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: palette.primary)),
                          ]),
                        ),
                      ),
                    ),
                ]),
              ],
            ),
            vGap(AppSpace.l),
            appErreur(_erreur),
            appButton(_occupe ? 'Envoi en cours…' : 'Envoyer ma réclamation', onPressed: _occupe || fiche.emfId.isEmpty ? null : _envoyer),
            vGap(AppSpace.m),
            const NoteInfo(
              icone: AppIcones.cadenas,
              texte: 'N’écrivez jamais votre code PIN ni votre mot de passe dans une réclamation.',
            ),
          ],
        ),
      ),
    );
  }
}

/// Choix d'un élément concerné (opération, tontine) : carte touchable, cochée quand elle est retenue.
class _ChoixLigne extends StatelessWidget {
  final String titre;
  final String detail;
  final bool choisi;
  final VoidCallback? onTap;
  const _ChoixLigne({required this.titre, required this.detail, required this.choisi, this.onTap});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Semantics(
      button: true,
      selected: choisi,
      child: Material(
        color: choisi ? palette.primary.withValues(alpha: .07) : palette.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: BorderSide(color: choisi ? palette.primary : palette.outlineVariant, width: choisi ? 1.5 : 1),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            child: Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(titre, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: palette.onSurface)),
                  Text(detail, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, color: palette.onSurfaceVariant)),
                ]),
              ),
              const SizedBox(width: AppSpace.s),
              Icon(choisi ? AppIcones.succesPlein : AppIcones.ajouter, size: 20, color: choisi ? palette.primary : palette.onSurfaceVariant),
            ]),
          ),
        ),
      ),
    );
  }
}

/// Photo jointe, avec le bouton pour la retirer.
class _Vignette extends StatelessWidget {
  final FichierAJoindre fichier;
  final VoidCallback? onRetirer;
  const _Vignette({required this.fichier, this.onRetirer});

  @override
  Widget build(BuildContext context) => SizedBox(
    width: 84,
    height: 84,
    child: Stack(clipBehavior: Clip.none, children: [
      Positioned.fill(
        child: ClipRRect(
          borderRadius: BorderRadius.circular(14),
          child: Image.memory(Uint8List.fromList(fichier.octets), fit: BoxFit.cover, errorBuilder: (_, _, _) => const ColoredBox(color: AppColors.bleuClair)),
        ),
      ),
      Positioned(
        top: -6,
        right: -6,
        child: Material(
          color: Colors.black87,
          shape: const CircleBorder(),
          child: IconButton(
            tooltip: 'Retirer la photo',
            visualDensity: VisualDensity.compact,
            constraints: const BoxConstraints.tightFor(width: 30, height: 30),
            padding: EdgeInsets.zero,
            onPressed: onRetirer,
            icon: const Icon(AppIcones.fermer, size: 14, color: Colors.white),
          ),
        ),
      ),
    ]),
  );
}
