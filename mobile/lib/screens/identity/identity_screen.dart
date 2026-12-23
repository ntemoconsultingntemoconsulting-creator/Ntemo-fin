import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/client.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import '../../services/session.dart';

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
      title: 'Vérification d’identité',
      children: [
        _niveaux(f.niveauKyc),
        vGap(12),
        if (f.bloque)
          appCard(
            const EmptyState(
              icon: Icons.block,
              title: 'Compte suspendu',
              message: 'Votre compte ne permet pas de nouvelle demande. Contactez le support.',
            ),
          )
        else if (s.dossierEnExamen)
          _etatDossier(s.dossiers.firstWhere((d) => d.enExamen))
        else if (f.niveauKyc >= 3)
          appCard(
            const EmptyState(
              icon: Icons.verified_user,
              title: 'Identité entièrement vérifiée',
              message: 'Votre compte est au niveau le plus élevé.',
            ),
          )
        else ...[
          if (dernier != null && dernier.statut != 'VALIDE') ...[_etatDossier(dernier), vGap(12)],
          _FormulaireDossier(fiche: f, niveau: f.niveauKyc >= 2 ? 3 : 2),
        ],
        vGap(16),
        const Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(Icons.lock_outline_rounded, size: 16, color: AppColors.muted),
            SizedBox(width: 8),
            Expanded(
              child: Text(
                'Vos photos sont transmises uniquement à votre établissement, qui vérifie votre identité. '
                'NTÊMO ne les utilise pas à d’autres fins.',
                style: TextStyle(color: AppColors.muted, fontSize: 12, height: 1.35),
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _niveaux(int niveau) => appCard(
    Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            const Expanded(
              child: Text('Votre niveau', style: TextStyle(color: AppColors.ink, fontSize: 15, fontWeight: FontWeight.w800)),
            ),
            appPill('NIVEAU $niveau', color: niveau >= 2 ? AppColors.green : AppColors.blue),
          ],
        ),
        vGap(10),
        for (final (n, t, d) in [
          (1, 'Inscrit', 'Compte créé ; votre établissement n’a pas encore vérifié votre identité.'),
          (2, 'Pièce et selfie', 'Compte d’épargne ouvert dans votre établissement.'),
          (3, 'Vérification renforcée', 'Justificatif de domicile, plafonds plus élevés.'),
        ])
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 5),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  width: 26,
                  height: 26,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: niveau >= n ? AppColors.green : (n == niveau + 1 ? AppColors.bleuClair : AppColors.background),
                    border: niveau >= n ? null : Border.all(color: n == niveau + 1 ? AppColors.blue : AppColors.line),
                  ),
                  child: niveau >= n
                      ? const Icon(Icons.check_rounded, size: 16, color: Colors.white)
                      : Text('$n', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: n == niveau + 1 ? AppColors.blue : AppColors.muted)),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('$n · $t',
                          style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: niveau >= n || n == niveau + 1 ? AppColors.ink : AppColors.muted)),
                      Text(d, style: const TextStyle(fontSize: 12, color: AppColors.muted, height: 1.3)),
                    ],
                  ),
                ),
              ],
            ),
          ),
      ],
    ),
  );

  Widget _etatDossier(DossierKyc d) {
    final (icone, couleur, titre, texte) = switch (d.statut) {
      'SOUMIS' => (
        Icons.hourglass_top,
        AppColors.blue,
        'Dossier en cours d’examen',
        'Votre établissement vérifie vos documents. Vous serez prévenu ici dès sa décision.',
      ),
      'A_COMPLETER' => (
        Icons.edit_note,
        const Color(0xFFB26A00),
        'Dossier à compléter',
        d.motif ?? 'Votre établissement demande un complément.',
      ),
      'REFUSE' => (Icons.cancel_outlined, AppColors.rouge, 'Dossier refusé', d.motif ?? 'Votre établissement a refusé le dossier.'),
      _ => (Icons.check_circle, AppColors.green, 'Dossier validé', 'Votre identité est vérifiée (niveau ${d.niveauDemande}).'),
    };
    return appCard(
      color: couleur.withValues(alpha: .07),
      Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icone, color: couleur),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  titre,
                  style: TextStyle(fontWeight: FontWeight.w800, color: couleur),
                ),
                vGap(4),
                Text(texte, style: const TextStyle(fontSize: 13, color: AppColors.ink, height: 1.35)),
                if (d.statut != 'SOUMIS' && d.statut != 'VALIDE') ...[
                  vGap(4),
                  const Text('Vous pouvez envoyer un nouveau dossier ci-dessous.', style: TextStyle(fontSize: 12, color: AppColors.muted)),
                ],
              ],
            ),
          ),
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
  late final Future<List<EmfPublic>> _emf = _chargerEmf();
  String _typePiece = 'CNI';
  DateTime? _delivrance;
  DateTime? _expiration;
  final _photos = <String, ({String nom, Uint8List octets})>{};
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

  Future<List<EmfPublic>> _chargerEmf() async {
    if (!_avecIdentite) return const [];
    final emf = await (IdentityScreen.emfDeTest ?? ClientService.instance.emfDisponibles)();
    // Un seul établissement : il est choisi d'office.
    if (emf.length == 1 && mounted) setState(() => _emfId = emf.first.id);
    return emf;
  }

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
    final source = selfie
        ? ImageSource.camera
        : await showModalBottomSheet<ImageSource>(
            context: context,
            showDragHandle: true,
            builder: (c) => SafeArea(
              child: Wrap(
                children: [
                  ListTile(
                    leading: const Icon(Icons.photo_camera_outlined),
                    title: const Text('Prendre une photo'),
                    onTap: () => Navigator.pop(c, ImageSource.camera),
                  ),
                  ListTile(
                    leading: const Icon(Icons.photo_library_outlined),
                    title: const Text('Choisir dans la galerie'),
                    onTap: () => Navigator.pop(c, ImageSource.gallery),
                  ),
                ],
              ),
            ),
          );
    if (source == null) return;
    try {
      // Compression pour rester sous 5 Mo et économiser les données mobiles.
      final x = await ImagePicker().pickImage(
        source: source,
        maxWidth: 1800,
        maxHeight: 1800,
        imageQuality: 80,
        preferredCameraDevice: selfie ? CameraDevice.front : CameraDevice.rear,
      );
      if (x == null) return;
      final octets = await x.readAsBytes();
      // Sur le web, le chemin n'a pas d'extension : on prend le nom du fichier choisi.
      final nom = x.name.contains('.') ? x.name : '${x.name}.${(x.mimeType ?? 'image/jpeg').split('/').last}';
      setState(() => _photos[type] = (nom: nom, octets: octets));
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
          vGap(12),
          ..._identite(),
          vGap(8),
          appErreur(_erreur),
          appButton('Continuer', onPressed: _continuer),
        ] else ...[
          if (_avecIdentite) ...[
            _etapes(2, 'Étape 2 sur 2 · Votre pièce et vos photos'),
            vGap(12),
            _resumeIdentite(),
            vGap(12),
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
              if (n == 2) const SizedBox(width: 6),
              Expanded(
                child: Container(
                  height: 5,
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
      vGap(8),
      Text(texte, style: const TextStyle(color: AppColors.ink, fontSize: 13, fontWeight: FontWeight.w600)),
    ],
  );

  /// Rappel de l'identité saisie à l'étape 1, modifiable.
  Widget _resumeIdentite() => appCard(
    Row(
      children: [
        const Icon(Icons.person_outline, color: AppColors.blue),
        const SizedBox(width: 10),
        Expanded(
          child: Text(
            '${_prenoms.text.trim()} ${_nom.text.trim().toUpperCase()}\nNé(e) le ${jourLisible(_naissance!)} · ${_ville.text.trim()}',
            style: const TextStyle(fontSize: 13, color: AppColors.ink, height: 1.4),
          ),
        ),
        TextButton(onPressed: _occupe ? null : () => setState(() => _identiteSaisie = false), child: const Text('Modifier')),
      ],
    ),
    padding: const EdgeInsets.fromLTRB(14, 10, 6, 10),
    color: AppColors.bleuClair,
  );

  List<Widget> _piece() => [
    appLabel('Type de pièce'),
    DropdownButtonFormField<String>(
      initialValue: _typePiece,
      isExpanded: true,
      decoration: appInputDecoration(''),
      items: [for (final e in typesPiece.entries) DropdownMenuItem(value: e.key, child: Text(e.value))],
      onChanged: _occupe ? null : (v) => setState(() => _typePiece = v ?? 'CNI'),
    ),
    vGap(12),
    appTextField(
      'Numéro de la pièce',
      controller: _numero,
      capitalization: TextCapitalization.characters,
      maxLength: 40,
      enabled: !_occupe,
      validator: (v) => (v == null || v.trim().length < 3) ? 'Numéro obligatoire' : null,
    ),
    Row(
      children: [
        Expanded(child: _date('Délivrée le (facultatif)', _delivrance, () => _choisirDate(expiration: false))),
        const SizedBox(width: 10),
        Expanded(child: _date('Expire le', _expiration, () => _choisirDate(expiration: true))),
      ],
    ),
    sectionTitle('Photos'),
    const Text(
      'Photo nette, entière, sans reflet. Pour le selfie : visage découvert, bien éclairé.',
      style: TextStyle(color: AppColors.muted, fontSize: 12),
    ),
    vGap(8),
    for (final type in _requises) _photo(type),
    vGap(8),
    appErreur(_erreur),
    if (_etape != null)
      Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Row(
          children: [
            const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)),
            const SizedBox(width: 10),
            Text(_etape!, style: const TextStyle(fontSize: 12)),
          ],
        ),
      ),
    appButton(_occupe ? 'Envoi en cours…' : 'Envoyer mon dossier', onPressed: _occupe ? null : _envoyer),
  ];

  /// Établissement et identité complète, demandés avec le premier dossier (niveau 2).
  List<Widget> _identite() => [
    appLabel('Votre établissement'),
    FutureBuilder(
      future: _emf,
      builder: (context, s) {
        if (s.connectionState != ConnectionState.done) return const LinearProgressIndicator();
        if (s.hasError || (s.data ?? const []).isEmpty) {
          return Text(
            s.hasError
                ? 'Liste des établissements indisponible. Revenez dans un instant.'
                : 'Aucun établissement n’accepte encore de nouveaux clients.',
            style: const TextStyle(color: AppColors.rouge, fontSize: 12),
          );
        }
        return DropdownButtonFormField<String>(
          initialValue: s.data!.any((e) => e.id == _emfId) ? _emfId : null,
          isExpanded: true,
          decoration: appInputDecoration('Choisir'),
          items: [
            for (final e in s.data!)
              DropdownMenuItem(
                value: e.id,
                child: Text('${e.sigle} · ${e.raisonSociale}${e.ville != null ? ' (${e.ville})' : ''}', overflow: TextOverflow.ellipsis),
              ),
          ],
          onChanged: _occupe ? null : (v) => setState(() => _emfId = v),
        );
      },
    ),
    const Padding(
      padding: EdgeInsets.only(top: 6, bottom: 12),
      child: Text('Votre argent sera détenu par cet établissement agréé.', style: TextStyle(color: AppColors.muted, fontSize: 12)),
    ),
    const Text('Écrivez comme sur votre pièce d’identité.', style: TextStyle(color: AppColors.muted, fontSize: 12)),
    vGap(8),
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
    vGap(12),
    appLabel('Sexe (facultatif)'),
    SegmentedButton<String?>(
      segments: const [
        ButtonSegment(value: 'F', label: Text('Femme')),
        ButtonSegment(value: 'M', label: Text('Homme')),
      ],
      selected: {_sexe},
      emptySelectionAllowed: true,
      onSelectionChanged: _occupe ? null : (s) => setState(() => _sexe = s.isEmpty ? null : s.first),
    ),
    vGap(12),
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
  ];

  /// Champ de date : même allure que les champs de saisie (blanc, bordure fine, icône de calendrier).
  /// Le libellé annoncé commence par la valeur affichée (« Choisir » ou la date).
  Widget _date(String libelle, DateTime? valeur, VoidCallback choisir, {String vide = 'Choisir'}) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      ExcludeSemantics(child: appLabel(libelle)),
      Semantics(
        button: true,
        label: '${valeur == null ? vide : jourLisible(valeur)}, $libelle',
        excludeSemantics: true,
        onTap: _occupe ? null : choisir,
        child: Material(
          color: Colors.white,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: const BorderSide(color: AppColors.line)),
          child: InkWell(
            borderRadius: BorderRadius.circular(16),
            onTap: _occupe ? null : choisir,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 15),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      valeur == null ? vide : jourLisible(valeur),
                      style: TextStyle(
                        fontSize: 15,
                        color: valeur == null ? const Color(0xFF98A2B3) : AppColors.ink,
                        fontWeight: valeur == null ? FontWeight.w400 : FontWeight.w600,
                      ),
                    ),
                  ),
                  const Icon(Icons.calendar_today_outlined, size: 18, color: AppColors.blue),
                ],
              ),
            ),
          ),
        ),
      ),
    ],
  );

  Widget _photo(String type) {
    final f = _photos[type];
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: appCard(
        Row(
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(8),
              child: SizedBox(
                width: 72,
                height: 54,
                child: f == null
                    ? Container(
                        color: AppColors.bleuClair,
                        child: Icon(type == 'SELFIE' ? Icons.face_outlined : Icons.credit_card, color: AppColors.blue),
                      )
                    : Image.memory(f.octets, fit: BoxFit.cover),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(libellesPhoto[type]!, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14, color: AppColors.ink)),
                  Row(
                    children: [
                      if (f != null) ...[const Icon(Icons.check_circle_rounded, size: 14, color: AppColors.green), const SizedBox(width: 4)],
                      Flexible(
                        child: Text(
                          f != null ? 'Photo ajoutée' : (type == 'SELFIE' ? 'Visage découvert' : 'À photographier'),
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(fontSize: 12, color: f != null ? AppColors.green : AppColors.muted),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            TextButton.icon(
              onPressed: _occupe ? null : () => _photographier(type),
              icon: Icon(f == null ? Icons.photo_camera_outlined : Icons.refresh, size: 18),
              label: Text(f == null ? 'Ajouter' : 'Reprendre'),
            ),
          ],
        ),
        padding: const EdgeInsets.all(10),
      ),
    );
  }
}
