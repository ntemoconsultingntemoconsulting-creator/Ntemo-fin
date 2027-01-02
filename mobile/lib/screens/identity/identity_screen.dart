import '../../core/preferences_app.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import 'camera_identite.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/carte_ntemo.dart';
import '../../core/widgets/mouvement.dart';
import '../../models/client.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import '../../services/session.dart';
import '../../services/verrou.dart';
import '../../core/app_icones.dart';

/// Vérification d'identité [KYC-02..05] : le client photographie sa pièce et prend un selfie,
/// les photos partent dans Storage (rangées sous son dossier), puis le dossier est envoyé à son
/// EMF, qui l'examine dans le portail. La décision s'affiche ici dès qu'elle est prise.
class IdentityScreen extends StatelessWidget {
  const IdentityScreen({super.key});

  /// Établissements ouverts aux nouveaux clients (remplacé dans les tests, sans serveur).
  static Future<List<EmfPublic>> Function()? emfDeTest;

  @override
  Widget build(BuildContext context) {
    final s = SessionClient.of(context);
    final f = s.fiche;
    final dernier = s.dernierDossier;
    return AppScrollPage(
      title: context.tr('Vérification d’identité', "Identity verification"),
      children: [
        Apparition(child: _niveaux(f.niveauKyc)),
        vGap(AppSpace.l),
        if (f.bloque)
          appCard(
            EmptyState(
              icon: AppIcones.bloque,
              title: context.tr('Compte suspendu', "Account suspended"),
              message: context.tr('Votre compte ne permet pas de nouvelle demande. Contactez le support.', "Your account cannot submit a new application. Please contact support."),
            ),
          )
        else if (s.dossierEnExamen)
          _etatDossier(context, s.dossiers.firstWhere((d) => d.enExamen))
        else if (f.niveauKyc >= 3)
          appCard(
            EmptyState(
              icon: AppIcones.identitePlein,
              title: context.tr('Identité entièrement vérifiée', "Identity fully verified"),
              message: context.tr('Votre compte est au niveau le plus élevé.', "Your account is at the highest verification level."),
            ),
          )
        else ...[
          if (dernier != null && dernier.statut != 'VALIDE') ...[_etatDossier(context, dernier), vGap(AppSpace.m)],
          _FormulaireDossier(fiche: f, niveau: f.niveauKyc >= 2 ? 3 : 2),
        ],
        vGap(AppSpace.l),
        const NoteInfo(
          icone: AppIcones.confidentialite,
          texte: 'Vos photos sont transmises uniquement à votre établissement, qui vérifie votre identité. '
              'NTÊMO ne les utilise pas à d’autres fins.',
        ),
      ],
    );
  }

  static const _niveauxKyc = [
    (1, 'Inscrit', 'Compte créé ; votre établissement n’a pas encore vérifié votre identité.'),
    (2, 'Pièce et selfie', 'Compte d’épargne ouvert dans votre établissement.'),
    (3, 'Vérification renforcée', 'Justificatif de domicile, plafonds plus élevés.'),
  ];

  /// En-tête : carte NTÊMO du niveau atteint, frise des trois niveaux et ce que débloque le suivant.
  Widget _niveaux(int niveau) {
    final n = niveau.clamp(1, 3);
    final actuel = _niveauxKyc.firstWhere((x) => x.$1 == n);
    final accent = niveau >= 2 ? AppColors.green : AppColors.blue;
    return CarteNtemo(
      couleurs: niveau >= 2 ? CarteNtemo.depuis(AppColors.green) : CarteNtemo.bleu,
      proportions: false,
      entete: const EnteteCarte(icone: AppIcones.identite, texte: 'Mon identité'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              Expanded(
                child: Text(actuel.$2, style: const TextStyle(color: Colors.white, fontSize: 23, fontWeight: FontWeight.w800, height: 1.15)),
              ),
              const SizedBox(width: AppSpace.s),
              appPill('NIVEAU $niveau', color: Colors.white, background: Colors.white24),
            ],
          ),
          vGap(AppSpace.xs),
          Text(actuel.$3, style: const TextStyle(color: blanc85, fontSize: 13, height: 1.4)),
          vGap(AppSpace.l),
          // Frise : un rond par niveau, plein quand il est atteint, relié au suivant.
          ExcludeSemantics(
            child: Row(
              children: [
                for (final (k, t, _) in _niveauxKyc) ...[
                  if (k > 1)
                    Expanded(
                      child: Container(
                        height: 3,
                        margin: const EdgeInsets.only(bottom: 20),
                        decoration: BoxDecoration(color: niveau >= k ? Colors.white : Colors.white30, borderRadius: BorderRadius.circular(2)),
                      ),
                    ),
                  Column(
                    children: [
                      AnimatedContainer(
                        duration: Mouvement.moyen,
                        width: 30,
                        height: 30,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: niveau >= k ? Colors.white : Colors.white.withValues(alpha: .08),
                          border: Border.all(color: niveau >= k ? Colors.white : Colors.white54, width: 2),
                        ),
                        child: niveau >= k
                            ? Icon(AppIcones.coche, size: 16, color: accent)
                            : Text('$k', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: Colors.white)),
                      ),
                      vGap(AppSpace.xs),
                      // Largeur fixe : les trois niveaux tiennent même sur un petit écran, texte agrandi.
                      SizedBox(
                        width: 66,
                        child: FittedBox(
                          fit: BoxFit.scaleDown,
                          child: Text(t.split(' ').first, style: TextStyle(fontSize: 11, color: niveau >= k ? Colors.white : blanc85, fontWeight: FontWeight.w600)),
                        ),
                      ),
                    ],
                  ),
                ],
              ],
            ),
          ),
          if (niveau < 3) ...[
            vGap(AppSpace.m),
            Container(
              padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
              decoration: BoxDecoration(color: Colors.white.withValues(alpha: .14), borderRadius: BorderRadius.circular(14)),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Padding(
                    padding: EdgeInsets.only(top: 1),
                    child: Icon(AppIcones.lancer, size: 16, color: Colors.white),
                  ),
                  const SizedBox(width: AppSpace.s),
                  Expanded(
                    child: Text(
                      'Niveau ${niveau + 1} : ${_niveauxKyc[niveau].$3}',
                      style: const TextStyle(color: Colors.white, fontSize: 12.5, height: 1.35, fontWeight: FontWeight.w500),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }

  /// Où en est le dernier dossier : encadré teinté, suivi en trois temps (envoyé, examen, décision).
  Widget _etatDossier(BuildContext context, DossierKyc d) {
    final palette = Theme.of(context).colorScheme;
    final (icone, couleur, titre, texte, decision) = switch (d.statut) {
      'SOUMIS' => (
        AppIcones.enAttente,
        AppColors.blue,
        'Dossier en cours d’examen',
        'Votre établissement vérifie vos documents. Vous serez prévenu ici dès sa décision.',
        'Décision',
      ),
      'A_COMPLETER' => (
        AppIcones.modifier,
        const Color(0xFFB26A00),
        'Dossier à compléter',
        d.motif ?? 'Votre établissement demande un complément.',
        'Complément',
      ),
      'REFUSE' => (AppIcones.annule, AppColors.rouge, 'Dossier refusé', d.motif ?? 'Votre établissement a refusé le dossier.', 'Refus'),
      _ => (AppIcones.succesPlein, AppColors.green, 'Dossier validé', 'Votre identité est vérifiée (niveau ${d.niveauDemande}).', 'Validé'),
    };
    final atteint = d.statut == 'SOUMIS' ? 2 : 3;
    final suivi = ['Envoyé', 'En examen', decision];
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(AppSpace.l),
      decoration: BoxDecoration(
        color: couleur.withValues(alpha: .08),
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: couleur.withValues(alpha: .22)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              TuileIcone(icone: icone, couleur: couleur, taille: 44),
              const SizedBox(width: AppSpace.m),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(titre, style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5, color: couleur)),
                    vGap(AppSpace.xs),
                    Text(texte, style: TextStyle(fontSize: 13.5, color: palette.onSurface, height: 1.4)),
                  ],
                ),
              ),
            ],
          ),
          vGap(AppSpace.l),
          // Suivi du dossier : trois segments, remplis jusqu'à l'étape atteinte.
          Semantics(
            label: 'Suivi du dossier : ${suivi.take(atteint).join(', ')}',
            excludeSemantics: true,
            child: Row(
              children: [
                for (final (i, e) in suivi.indexed) ...[
                  if (i > 0) const SizedBox(width: 6),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Container(
                          height: 5,
                          decoration: BoxDecoration(
                            color: i < atteint ? couleur : couleur.withValues(alpha: .18),
                            borderRadius: BorderRadius.circular(3),
                          ),
                        ),
                        vGap(6),
                        Text(
                          e,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 11.5,
                            fontWeight: i == atteint - 1 ? FontWeight.w700 : FontWeight.w500,
                            color: i < atteint ? palette.onSurface : palette.onSurfaceVariant,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),
          if (d.statut != 'SOUMIS' && d.statut != 'VALIDE') ...[
            vGap(AppSpace.m),
            Row(
              children: [
                Icon(AppIcones.suivant, size: 15, color: palette.onSurfaceVariant),
                const SizedBox(width: 6),
                Expanded(
                  child: Text('Vous pouvez envoyer un nouveau dossier ci-dessous.', style: TextStyle(fontSize: 12.5, color: palette.onSurfaceVariant)),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

class _FormulaireDossier extends StatefulWidget {
  final FicheClient fiche;
  final int niveau;
  const _FormulaireDossier({required this.fiche, required this.niveau});
  @override
  State<_FormulaireDossier> createState() => _FormulaireDossierState();
}

class _FormulaireDossierState extends State<_FormulaireDossier> {
  final _form = GlobalKey<FormState>();
  final _numero = TextEditingController();
  // Identité (niveau 2) : pré-remplie avec ce que la fiche connaît déjà.
  late final _nom = TextEditingController(text: widget.fiche.nom);
  late final _prenoms = TextEditingController(text: widget.fiche.prenoms);
  late final _ville = TextEditingController(text: (widget.fiche.ville ?? '').isEmpty ? 'Brazzaville' : widget.fiche.ville);
  late final _quartier = TextEditingController(text: widget.fiche.quartier ?? '');
  late final _profession = TextEditingController(text: widget.fiche.profession ?? '');
  late DateTime? _naissance = DateTime.tryParse(widget.fiche.dateNaissance ?? '');
  late String? _sexe = widget.fiche.sexe;
  late String? _emfId = widget.fiche.emfId.isEmpty ? null : widget.fiche.emfId;
  /// Établissements ouverts : null pendant le chargement ; [_emfErreur] si la liste n'a pas pu être lue.
  List<EmfPublic>? _emf;
  bool _emfErreur = false;
  String _typePiece = 'CNI';
  DateTime? _delivrance;
  DateTime? _expiration;
  final _photos = <String, PhotoIdentite>{};
  bool _occupe = false;
  String? _etape;
  String? _erreur;

  bool get _avecIdentite => widget.niveau == 2;

  /// Niveau 2 en deux temps : d'abord l'établissement et l'identité, puis la pièce et les photos.
  bool _identiteSaisie = false;

  void _continuer() {
    setState(() => _erreur = null);
    if (!_form.currentState!.validate()) return;
    final e = _erreurIdentite();
    if (e != null) {
      setState(() => _erreur = e);
      return;
    }
    setState(() => _identiteSaisie = true);
    Scrollable.maybeOf(context)?.position.jumpTo(0);
  }

  String? _erreurIdentite() {
    if (!_avecIdentite) return null;
    if (_emfId == null) return 'Choisissez votre établissement.';
    if (_naissance == null) return 'Indiquez votre date de naissance.';
    if (age(_naissance!, DateTime.now()) < majorite) return 'Il faut avoir au moins $majorite ans pour ouvrir un compte.';
    return null;
  }

  @override
  void initState() {
    super.initState();
    if (_avecIdentite) _chargerEmf();
  }

  /// Charge (ou recharge) les établissements ouverts aux nouveaux clients.
  Future<void> _chargerEmf() async {
    setState(() {
      _emf = null;
      _emfErreur = false;
    });
    try {
      final emf = await (IdentityScreen.emfDeTest ?? ClientService.instance.emfDisponibles)();
      if (!mounted) return;
      setState(() {
        _emf = emf;
        _erreur = null;
        // Un seul établissement : il est choisi d'office. Un choix qui n'est plus ouvert est oublié.
        if (emf.length == 1) {
          _emfId = emf.first.id;
        } else if (!emf.any((e) => e.id == _emfId)) {
          _emfId = null;
        }
      });
    } catch (_) {
      if (mounted) setState(() => _emfErreur = true);
    }
  }

  /// L'étape 1 ne peut aboutir que si au moins un établissement est ouvert.
  bool get _emfOuverts => _emf?.isNotEmpty ?? false;

  @override
  void dispose() {
    for (final c in [_numero, _nom, _prenoms, _ville, _quartier, _profession]) {
      c.dispose();
    }
    super.dispose();
  }

  String? _obligatoire(String? v) => (v == null || v.trim().isEmpty) ? 'Champ obligatoire' : null;

  Future<void> _choisirNaissance() async {
    final aujourdhui = DateTime.now();
    final d = await showDatePicker(
      context: context,
      locale: const Locale('fr'),
      initialDate: _naissance ?? DateTime(aujourdhui.year - 25, 1, 1),
      firstDate: DateTime(aujourdhui.year - 110),
      lastDate: aujourdhui,
      initialEntryMode: DatePickerEntryMode.input,
      helpText: 'Date de naissance',
    );
    if (d != null) setState(() => _naissance = d);
  }

  List<String> get _requises => photosRequises(_typePiece, widget.niveau);

  Future<void> _photographier(String type) async {
    final selfie = type == 'SELFIE';
    // Sur le téléphone, la pièce et le selfie se prennent avec la caméra de l'application, qui les
    // vérifie : une image de la galerie (capture d'écran, photo d'une autre pièce…) n'est pas
    // acceptée. La galerie reste offerte sur le web et pour le justificatif de domicile.
    final cameraSeule = selfie || (!kIsWeb && type.startsWith('PIECE_'));
    final source = cameraSeule
        ? ImageSource.camera
        : await showModalBottomSheet<ImageSource>(
            context: context,
            showDragHandle: true,
            builder: (c) => SafeArea(
              child: Wrap(
                children: [
                  ListTile(
                    leading: const Icon(AppIcones.camera),
                    title: const Text('Prendre une photo'),
                    onTap: () => Navigator.pop(c, ImageSource.camera),
                  ),
                  ListTile(
                    leading: const Icon(AppIcones.galerie),
                    title: const Text('Choisir dans la galerie'),
                    onTap: () => Navigator.pop(c, ImageSource.gallery),
                  ),
                ],
              ),
            ),
          );
    if (source == null || !mounted) return;
    // Sur le téléphone, la caméra intégrée : l'application reste ouverte (l'appareil photo du système
    // peut la fermer et perdre la photo), avec un guide et, pour le selfie, la prise automatique.
    if (source == ImageSource.camera && !kIsWeb) {
      // Le client tient son téléphone sans toucher l'écran (prise automatique) : pas d'inactivité.
      final photo = await Verrou.sortie(() => CameraIdentite.ouvrir(
            context,
            sujet: selfie ? SujetPhoto.selfie : type.startsWith('PIECE_') ? SujetPhoto.piece : SujetPhoto.document,
            titre: libellesPhoto[type] ?? 'Photo',
            recto: type != 'PIECE_VERSO',
            numero: _numero.text.trim().isEmpty ? null : _numero.text.trim(),
            nom: _nom.text.trim().isEmpty ? null : _nom.text.trim(),
          ));
      if (photo == null || !mounted) return;
      if (photo.octets.length >= tailleMaxPhoto) {
        setState(() => _erreur = 'Photo trop lourde (5 Mo maximum). Reprenez-la.');
        return;
      }
      setState(() => _photos[type] = photo);
      return;
    }
    try {
      // Compression pour rester sous 5 Mo et économiser les données mobiles.
      // La galerie (ou l'appareil photo du navigateur) est une autre application : le temps passé à
      // choisir n'est pas de l'inactivité, le code PIN n'est pas redemandé au retour (verrou.dart).
      final x = await Verrou.sortie(() => ImagePicker().pickImage(
            source: source,
            maxWidth: 1800,
            maxHeight: 1800,
            imageQuality: 80,
            preferredCameraDevice: selfie ? CameraDevice.front : CameraDevice.rear,
          ));
      if (x == null) return;
      final octets = await x.readAsBytes();
      // Sur le web, le chemin n'a pas d'extension : on prend le nom du fichier choisi.
      final nom = x.name.contains('.') ? x.name : '${x.name}.${(x.mimeType ?? 'image/jpeg').split('/').last}';
      setState(() => _photos[type] = (nom: nom, octets: octets, controle: null));
    } catch (_) {
      setState(() => _erreur = 'Appareil photo indisponible. Autorisez l’accès à la caméra dans les réglages.');
    }
  }

  Future<void> _choisirDate({required bool expiration}) async {
    final aujourdhui = DateTime.now();
    final d = await showDatePicker(
      context: context,
      locale: const Locale('fr'),
      initialDate: expiration ? (_expiration ?? aujourdhui) : (_delivrance ?? aujourdhui),
      firstDate: expiration ? aujourdhui : DateTime(aujourdhui.year - 30),
      lastDate: expiration ? DateTime(aujourdhui.year + 30) : aujourdhui,
      initialEntryMode: DatePickerEntryMode.input,
      helpText: expiration ? 'Date d’expiration' : 'Date de délivrance',
    );
    if (d != null) setState(() => expiration ? _expiration = d : _delivrance = d);
  }

  Future<void> _envoyer() async {
    setState(() => _erreur = null);
    if (!_form.currentState!.validate()) return;
    final manquantes = _requises.where((t) => !_photos.containsKey(t)).map((t) => libellesPhoto[t]!.toLowerCase()).toList();
    // L'identité a été vérifiée à l'étape 1 ; on la revérifie au cas où elle aurait été modifiée.
    var e = _erreurIdentite();
    if (e != null) {
      setState(() => _identiteSaisie = false);
    } else if (_expiration == null) {
      e = 'Indiquez la date d’expiration de la pièce.';
    } else if (_delivrance != null && !_delivrance!.isBefore(_expiration!)) {
      e = 'La date de délivrance doit précéder la date d’expiration.';
    } else if (manquantes.isNotEmpty) {
      e = 'Photos manquantes : ${manquantes.join(', ')}.';
    }
    if (e != null) {
      setState(() => _erreur = e);
      return;
    }
    setState(() => _occupe = true);
    final service = ClientService.instance;
    // Nouvel identifiant à chaque envoi : une photo déposée ne peut être ni remplacée ni effacée.
    final dossierId = service.nouveauDossierId();
    final emfId = _avecIdentite ? _emfId! : widget.fiche.emfId;
    try {
      final documents = <Map<String, String>>[];
      var i = 0;
      for (final type in _requises) {
        setState(() => _etape = 'Envoi des photos (${++i}/${_requises.length})…');
        final chemin = await service.envoyerPhoto(
          emfId: emfId,
          dossierId: dossierId,
          type: type,
          nom: _photos[type]!.nom,
          octets: _photos[type]!.octets,
        );
        documents.add({'type': type, 'chemin': chemin});
      }
      setState(() => _etape = 'Envoi du dossier…');
      await service.soumettreKyc({
        'dossier_id': dossierId,
        'niveau_demande': widget.niveau,
        'type_piece': _typePiece,
        'numero_piece': _numero.text.trim(),
        'date_delivrance': _delivrance == null ? null : jourIso(_delivrance!),
        'date_expiration': jourIso(_expiration!),
        'documents': documents,
        // Contrôles faits par le téléphone sur chaque photo (indicatifs : le serveur relit la pièce).
        'controles_appareil': {
          for (final t in _requises)
            if (_photos[t]?.controle != null) t: _photos[t]!.controle,
        },
        if (_avecIdentite)
          'identite': {
            'emf_id': emfId,
            'nom': _nom.text.trim(),
            'prenoms': _prenoms.text.trim(),
            'date_naissance': jourIso(_naissance!),
            'sexe': _sexe,
            'ville': _ville.text.trim(),
            'quartier': _quartier.text.trim(),
            'profession': _profession.text.trim(),
          },
      });
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Dossier envoyé à votre établissement.')));
      }
      // Le dossier apparaît en direct : l'écran passe à « en cours d'examen ».
    } on ErreurApp catch (x) {
      if (mounted) setState(() => _erreur = x.message);
    } finally {
      if (mounted) {
        setState(() {
          _occupe = false;
          _etape = null;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) => Form(
    key: _form,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        sectionTitle(widget.niveau == 2 ? 'Vérifier mon identité (niveau 2)' : 'Passer au niveau 3'),
        if (_avecIdentite && !_identiteSaisie) ...[
          _etapes(1, 'Étape 1 sur 2 · Vos informations'),
          vGap(AppSpace.l),
          const _APreparer(),
          vGap(AppSpace.l),
          ..._identite(),
          vGap(AppSpace.l),
          appErreur(_erreur),
          appButton(context.tr('Continuer', "Continue"), onPressed: _emfOuverts ? _continuer : null),
        ] else ...[
          if (_avecIdentite) ...[
            _etapes(2, 'Étape 2 sur 2 · Votre pièce et vos photos'),
            vGap(AppSpace.l),
            _resumeIdentite(),
            vGap(AppSpace.l),
          ],
          ..._piece(),
        ],
      ],
    ),
  );

  /// Où en est le client : deux segments, le texte de l'étape en dessous.
  Widget _etapes(int etape, String texte) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      ExcludeSemantics(
        child: Row(
          children: [
            for (final n in [1, 2]) ...[
              if (n == 2) const SizedBox(width: AppSpace.s),
              Expanded(
                child: AnimatedContainer(
                  duration: Mouvement.moyen,
                  height: 6,
                  decoration: BoxDecoration(
                    color: n <= etape ? AppColors.blue : AppColors.line,
                    borderRadius: BorderRadius.circular(4),
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
      vGap(AppSpace.s),
      Text(texte, style: TextStyle(color: Theme.of(context).colorScheme.onSurface, fontSize: 13.5, fontWeight: FontWeight.w600)),
    ],
  );

  /// Rappel de l'identité saisie à l'étape 1, modifiable.
  Widget _resumeIdentite() => appCard(
    Row(
      children: [
        const TuileIcone(icone: AppIcones.profil, fond: Colors.white, taille: 40),
        const SizedBox(width: AppSpace.m),
        Expanded(
          child: Text(
            '${_prenoms.text.trim()} ${_nom.text.trim().toUpperCase()}\nNé(e) le ${jourLisible(_naissance!)} · ${_ville.text.trim()}',
            style: TextStyle(fontSize: 13.5, color: Theme.of(context).colorScheme.onSurface, height: 1.4),
          ),
        ),
        TextButton(onPressed: _occupe ? null : () => setState(() => _identiteSaisie = false), child: const Text('Modifier')),
      ],
    ),
    padding: const EdgeInsets.fromLTRB(AppSpace.m, AppSpace.m, AppSpace.xs, AppSpace.m),
    color: AppColors.blue.withValues(alpha: .08),
  );

  List<Widget> _piece() => [
    SectionNumerotee(numero: _avecIdentite ? 3 : 1, titre: 'Votre pièce d’identité', aide: 'La pièce doit être en cours de validité.', children: [
      appLabel('Type de pièce'),
      DropdownButtonFormField<String>(
        initialValue: _typePiece,
        isExpanded: true,
        decoration: appInputDecoration(''),
        items: [for (final e in typesPiece.entries) DropdownMenuItem(value: e.key, child: Text(e.value))],
        onChanged: _occupe ? null : (v) => setState(() => _typePiece = v ?? 'CNI'),
      ),
      vGap(AppSpace.m),
      appTextField(
        'Numéro de la pièce',
        controller: _numero,
        capitalization: TextCapitalization.characters,
        maxLength: 40,
        enabled: !_occupe,
        validator: (v) => (v == null || v.trim().length < 3) ? 'Numéro obligatoire' : null,
      ),
      Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(child: _date('Délivrée le (facultatif)', _delivrance, () => _choisirDate(expiration: false))),
          const SizedBox(width: AppSpace.m),
          Expanded(child: _date('Expire le', _expiration, () => _choisirDate(expiration: true))),
        ],
      ),
    ]),
    vGap(AppSpace.l),
    SectionNumerotee(
      numero: _avecIdentite ? 4 : 2,
      titre: 'Photos',
      aide: 'Photo nette, entière, sans reflet. Pour le selfie : visage découvert, bien éclairé.',
      couleur: _requises.every(_photos.containsKey) ? AppColors.green : AppColors.blue,
      children: [
        _avancementPhotos(),
        vGap(AppSpace.m),
        for (final (i, type) in _requises.indexed) ...[
          if (i > 0) vGap(AppSpace.s),
          _photo(type),
        ],
      ],
    ),
    vGap(AppSpace.l),
    appErreur(_erreur),
    if (_etape != null)
      Padding(
        padding: const EdgeInsets.only(bottom: AppSpace.m),
        child: Container(
          padding: const EdgeInsets.all(AppSpace.m),
          decoration: BoxDecoration(color: AppColors.blue.withValues(alpha: .1), borderRadius: BorderRadius.circular(16)),
          child: Row(
            children: [
              const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2.2)),
              const SizedBox(width: AppSpace.m),
              Expanded(child: Text(_etape!, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: AppColors.blue))),
            ],
          ),
        ),
      ),
    appButton(_occupe ? 'Envoi en cours…' : 'Envoyer mon dossier', onPressed: _occupe ? null : _envoyer),
  ];

  /// Choix de l'établissement : chargement, liste vide ou indisponible (avec « Réessayer »), sinon une carte par établissement.
  Widget _choixEtablissement() {
    final emf = _emf;
    if (_emfErreur || (emf != null && emf.isEmpty)) {
      return _EtatEtablissements(
        erreur: _emfErreur,
        onReessayer: _occupe ? null : _chargerEmf,
      );
    }
    if (emf == null) {
      return Semantics(
        label: 'Recherche des établissements',
        child: const Padding(
          padding: EdgeInsets.symmetric(vertical: AppSpace.s),
          child: LinearProgressIndicator(),
        ),
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        for (final e in emf) ...[
          CarteEtablissement(
            emf: e,
            choisi: e.id == _emfId,
            onTap: _occupe || emf.length == 1 ? null : () => setState(() {
              _emfId = e.id;
              _erreur = null;
            }),
          ),
          if (e != emf.last) vGap(AppSpace.s),
        ],
        if (emf.length == 1) ...[
          vGap(AppSpace.s),
          Text(
            'C’est le seul établissement ouvert pour le moment : il est choisi pour vous.',
            style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant),
          ),
        ],
      ],
    );
  }

  /// Établissement et identité complète, demandés avec le premier dossier (niveau 2).
  List<Widget> _identite() => [
    SectionNumerotee(
      numero: 1,
      titre: 'Votre établissement',
      aide: 'Votre argent sera détenu par cet établissement agréé.',
      children: [_choixEtablissement()],
    ),
    vGap(AppSpace.l),
    SectionNumerotee(
      numero: 2,
      titre: 'Votre identité',
      aide: 'Écrivez comme sur votre pièce d’identité.',
      children: [
        appTextField(
          'Nom',
          controller: _nom,
          capitalization: TextCapitalization.characters,
          validator: _obligatoire,
          maxLength: 80,
          enabled: !_occupe,
        ),
        appTextField(
          'Prénoms',
          controller: _prenoms,
          capitalization: TextCapitalization.words,
          validator: _obligatoire,
          maxLength: 120,
          enabled: !_occupe,
        ),
        _date('Date de naissance', _naissance, _choisirNaissance, vide: 'Choisir la date'),
        vGap(AppSpace.m),
        appLabel('Sexe (facultatif)'),
        Wrap(
          spacing: AppSpace.s,
          children: [
            for (final (v, t) in const [('F', 'Femme'), ('M', 'Homme')])
              PuceChoix(
                texte: t,
                choisi: _sexe == v,
                onTap: () {
                  if (_occupe) return;
                  setState(() => _sexe = _sexe == v ? null : v);
                },
              ),
          ],
        ),
        vGap(AppSpace.l),
        appTextField(
          'Ville',
          controller: _ville,
          capitalization: TextCapitalization.words,
          validator: _obligatoire,
          maxLength: 80,
          enabled: !_occupe,
        ),
        appTextField(
          'Quartier (facultatif)',
          controller: _quartier,
          capitalization: TextCapitalization.words,
          maxLength: 80,
          enabled: !_occupe,
        ),
        appTextField(
          'Profession (facultatif)',
          controller: _profession,
          capitalization: TextCapitalization.sentences,
          maxLength: 80,
          enabled: !_occupe,
        ),
      ],
    ),
  ];

  Widget _date(String libelle, DateTime? valeur, VoidCallback choisir, {String vide = 'Choisir'}) =>
      ChampDate(libelle: libelle, valeur: valeur, onTap: _occupe ? null : choisir, vide: vide);

  /// « 2 photos sur 3 » et une barre qui se remplit.
  Widget _avancementPhotos() {
    final faites = _requises.where(_photos.containsKey).length;
    final total = _requises.length;
    final palette = Theme.of(context).colorScheme;
    final complet = faites == total;
    return Row(
      children: [
        Text(
          '$faites photo${faites > 1 ? 's' : ''} sur $total',
          style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: complet ? AppColors.green : palette.onSurfaceVariant),
        ),
        const SizedBox(width: AppSpace.m),
        Expanded(
          child: ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: TweenAnimationBuilder<double>(
              tween: Tween(end: total == 0 ? 0 : faites / total),
              duration: Mouvement.moyen,
              builder: (_, t, _) => LinearProgressIndicator(
                value: t,
                minHeight: 6,
                color: complet ? AppColors.green : AppColors.blue,
                backgroundColor: palette.outlineVariant.withValues(alpha: .5),
              ),
            ),
          ),
        ),
      ],
    );
  }

  /// Une photo à fournir : tuile touchable, aperçu (ou pictogramme), état et bouton.
  Widget _photo(String type) {
    final f = _photos[type];
    final palette = Theme.of(context).colorScheme;
    final faite = f != null;
    return LayoutBuilder(builder: (context, contraintes) => _tuilePhoto(type, f, faite, palette, etroit: contraintes.maxWidth < 300));
  }

  Widget _tuilePhoto(String type, PhotoIdentite? f, bool faite, ColorScheme palette, {required bool etroit}) {
    return Material(
      color: palette.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: faite ? AppColors.green.withValues(alpha: .5) : palette.outlineVariant, width: faite ? 1.4 : 1),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: _occupe ? null : () => _photographier(type),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(10, 10, 4, 10),
          child: Row(
            children: [
              ClipRRect(
                borderRadius: BorderRadius.circular(12),
                child: AnimatedSwitcher(
                  duration: Mouvement.moyen,
                  child: SizedBox(
                    key: ValueKey(faite),
                    width: 60,
                    height: 60,
                    child: !faite
                        ? ColoredBox(
                            color: AppColors.blue.withValues(alpha: .1),
                            child: Icon(type == 'SELFIE' ? AppIcones.selfie : AppIcones.carte, color: AppColors.blue, size: 26),
                          )
                        : Image.memory(f!.octets, fit: BoxFit.cover),
                  ),
                ),
              ),
              const SizedBox(width: AppSpace.m),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(libellesPhoto[type]!, style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14.5, color: palette.onSurface)),
                    vGap(AppSpace.xs),
                    faite
                        ? switch (f!.controle?['reconnue']) {
                            true => appPill(type == 'SELFIE' ? 'Visage vérifié' : 'Pièce reconnue', color: AppColors.green),
                            false => appPill('Non reconnue', color: AppColors.rouge),
                            _ => appPill('Photo ajoutée', color: AppColors.green),
                          }
                        : Text(type == 'SELFIE' ? 'Visage découvert' : 'À photographier', style: TextStyle(fontSize: 12.5, color: palette.onSurfaceVariant)),
                  ],
                ),
              ),
              // Ligne étroite (petit écran, texte agrandi) : l'icône seule, le libellé en infobulle.
              if (etroit)
                IconButton(
                  tooltip: !faite ? 'Ajouter' : 'Reprendre',
                  color: AppColors.blue,
                  onPressed: _occupe ? null : () => _photographier(type),
                  icon: Icon(!faite ? AppIcones.camera : AppIcones.actualiser, size: 20),
                )
              else
                TextButton.icon(
                  onPressed: _occupe ? null : () => _photographier(type),
                  icon: Icon(!faite ? AppIcones.camera : AppIcones.actualiser, size: 18),
                  label: Text(!faite ? 'Ajouter' : 'Reprendre'),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Ce qu'il faut avoir sous la main avant de commencer.
class _APreparer extends StatelessWidget {
  const _APreparer();

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    const elements = [
      (AppIcones.pieceIdentite, 'Votre pièce valide'),
      (AppIcones.soleil, 'Un endroit éclairé'),
      (AppIcones.horloge, 'Environ 5 minutes'),
    ];
    return Container(
      padding: const EdgeInsets.fromLTRB(AppSpace.m, AppSpace.m, AppSpace.m, AppSpace.m),
      decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(20)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Avant de commencer', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: palette.onSurface)),
          vGap(AppSpace.m),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              for (final (i, (icone, texte)) in elements.indexed) ...[
                if (i > 0) const SizedBox(width: AppSpace.s),
                Expanded(
                  child: Column(
                    children: [
                      TuileIcone(icone: icone, taille: 40),
                      vGap(AppSpace.s),
                      Text(texte, textAlign: TextAlign.center, maxLines: 2, overflow: TextOverflow.ellipsis,
                          style: TextStyle(fontSize: 12, height: 1.3, color: palette.onSurfaceVariant, fontWeight: FontWeight.w500)),
                    ],
                  ),
                ),
              ],
            ],
          ),
        ],
      ),
    );
  }
}

/// Un établissement à choisir : sigle, raison sociale et ville, coche quand il est retenu.
class CarteEtablissement extends StatelessWidget {
  final EmfPublic emf;
  final bool choisi;
  final VoidCallback? onTap;
  const CarteEtablissement({super.key, required this.emf, required this.choisi, this.onTap});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final detail = [if (emf.raisonSociale.isNotEmpty) emf.raisonSociale, ?emf.ville].join(' · ');
    return Semantics(
      button: onTap != null,
      selected: choisi,
      label: '${emf.sigle}${detail.isEmpty ? '' : ', $detail'}${choisi ? ', choisi' : ''}',
      excludeSemantics: true,
      onTap: onTap,
      child: Material(
        color: choisi ? palette.primary.withValues(alpha: .07) : palette.surface,
        borderRadius: BorderRadius.circular(16),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(16),
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 200),
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: choisi ? palette.primary : palette.outlineVariant, width: choisi ? 1.6 : 1),
            ),
            child: Row(
              children: [
                const TuileIcone(icone: AppIcones.etablissement, taille: 40),
                const SizedBox(width: AppSpace.m),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(emf.sigle, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: palette.onSurface)),
                      if (detail.isNotEmpty) ...[
                        const SizedBox(height: 2),
                        Text(detail, maxLines: 2, overflow: TextOverflow.ellipsis,
                            style: TextStyle(fontSize: 12.5, height: 1.3, color: palette.onSurfaceVariant)),
                      ],
                    ],
                  ),
                ),
                const SizedBox(width: AppSpace.s),
                AnimatedSwitcher(
                  duration: const Duration(milliseconds: 200),
                  child: choisi
                      ? Icon(AppIcones.succesPlein, key: const ValueKey(true), color: palette.primary, size: 24)
                      : Container(
                          key: const ValueKey(false),
                          width: 22,
                          height: 22,
                          margin: const EdgeInsets.all(1),
                          decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: palette.outline, width: 1.6)),
                        ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Aucun établissement ouvert, ou liste illisible : explication et « Réessayer ».
class _EtatEtablissements extends StatelessWidget {
  final bool erreur;
  final VoidCallback? onReessayer;
  const _EtatEtablissements({required this.erreur, required this.onReessayer});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final (icone, couleur, titre, message) = erreur
        ? (AppIcones.horsLigne, AppColors.rouge, 'Liste indisponible',
            'Les établissements n’ont pas pu être chargés. Vérifiez votre connexion, puis réessayez.')
        : (AppIcones.enAttente, AppColors.blue, 'Ouverture des comptes très bientôt',
            'Aucun établissement partenaire n’accepte encore de nouveaux clients. Revenez un peu plus tard : '
                'vos informations déjà saisies sont conservées.');
    return Column(
      children: [
        TuileIcone(icone: icone, couleur: couleur, taille: 52),
        vGap(AppSpace.m),
        Text(titre, textAlign: TextAlign.center, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: palette.onSurface)),
        vGap(6),
        Text(message, textAlign: TextAlign.center, style: TextStyle(fontSize: 12.5, height: 1.4, color: palette.onSurfaceVariant)),
        vGap(AppSpace.l),
        appButtonContour('Réessayer', icone: AppIcones.actualiser, onPressed: onReessayer),
      ],
    );
  }
}
