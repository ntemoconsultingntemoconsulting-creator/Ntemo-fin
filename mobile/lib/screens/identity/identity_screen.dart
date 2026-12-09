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

  @override
  Widget build(BuildContext context) {
    final s = SessionClient.of(context);
    final f = s.fiche;
    final dernier = s.dernierDossier;
    return AppScrollPage(title: 'Vérification d’identité', children: [
      _niveaux(f.niveauKyc),
      vGap(12),
      if (f.bloque)
        appCard(const EmptyState(
          icon: Icons.block,
          title: 'Compte suspendu',
          message: 'Votre compte ne permet pas de nouvelle demande. Contactez le support.',
        ))
      else if (s.dossierEnExamen)
        _etatDossier(s.dossiers.firstWhere((d) => d.enExamen))
      else if (f.niveauKyc >= 3)
        appCard(const EmptyState(
          icon: Icons.verified_user,
          title: 'Identité entièrement vérifiée',
          message: 'Votre compte est au niveau le plus élevé.',
        ))
      else ...[
        if (dernier != null && dernier.statut != 'VALIDE') ...[_etatDossier(dernier), vGap(12)],
        _FormulaireDossier(fiche: f, niveau: f.niveauKyc >= 2 ? 3 : 2),
      ],
      vGap(16),
      const Text('Vos photos sont transmises uniquement à votre établissement, qui vérifie votre identité. '
          'NTÊMO ne les utilise pas à d’autres fins.', style: TextStyle(color: AppColors.muted, fontSize: 10)),
    ]);
  }

  Widget _niveaux(int niveau) => appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          const Expanded(child: Text('Votre niveau', style: TextStyle(color: AppColors.muted, fontSize: 12))),
          appPill('NIVEAU $niveau', color: niveau >= 2 ? AppColors.green : AppColors.blue),
        ]),
        vGap(8),
        for (final (n, t, d) in [
          (1, 'Inscrit', 'Compte créé ; votre établissement n’a pas encore vérifié votre identité'),
          (2, 'Pièce et selfie', 'Compte d’épargne ouvert à votre EMF'),
          (3, 'Vérification renforcée', 'Justificatif de domicile, plafonds plus élevés'),
        ])
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Row(children: [
              Icon(niveau >= n ? Icons.check_circle : Icons.radio_button_unchecked, size: 18, color: niveau >= n ? AppColors.green : AppColors.muted),
              const SizedBox(width: 8),
              Expanded(child: Text('$n · $t', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600))),
              Flexible(child: Text(d, textAlign: TextAlign.right, style: const TextStyle(fontSize: 10, color: AppColors.muted))),
            ]),
          ),
      ]));

  Widget _etatDossier(DossierKyc d) {
    final (icone, couleur, titre, texte) = switch (d.statut) {
      'SOUMIS' => (Icons.hourglass_top, AppColors.blue, 'Dossier en cours d’examen', 'Votre établissement vérifie vos documents. Vous serez prévenu ici dès sa décision.'),
      'A_COMPLETER' => (Icons.edit_note, const Color(0xFFB26A00), 'Dossier à compléter', d.motif ?? 'Votre établissement demande un complément.'),
      'REFUSE' => (Icons.cancel_outlined, const Color(0xFFB3261E), 'Dossier refusé', d.motif ?? 'Votre établissement a refusé le dossier.'),
      _ => (Icons.check_circle, AppColors.green, 'Dossier validé', 'Votre identité est vérifiée (niveau ${d.niveauDemande}).'),
    };
    return appCard(Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Icon(icone, color: couleur),
      const SizedBox(width: 10),
      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(titre, style: TextStyle(fontWeight: FontWeight.w800, color: couleur)),
        vGap(4),
        Text(texte, style: const TextStyle(fontSize: 12)),
        if (d.statut != 'SOUMIS' && d.statut != 'VALIDE') ...[
          vGap(4),
          const Text('Vous pouvez envoyer un nouveau dossier ci-dessous.', style: TextStyle(fontSize: 11, color: AppColors.muted)),
        ],
      ])),
    ]));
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
  String _typePiece = 'CNI';
  DateTime? _delivrance;
  DateTime? _expiration;
  final _photos = <String, ({String nom, Uint8List octets})>{};
  bool _occupe = false;
  String? _etape;
  String? _erreur;

  @override
  void dispose() {
    _numero.dispose();
    super.dispose();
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
              child: Wrap(children: [
                ListTile(leading: const Icon(Icons.photo_camera_outlined), title: const Text('Prendre une photo'), onTap: () => Navigator.pop(c, ImageSource.camera)),
                ListTile(leading: const Icon(Icons.photo_library_outlined), title: const Text('Choisir dans la galerie'), onTap: () => Navigator.pop(c, ImageSource.gallery)),
              ]),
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
    String? e;
    if (_expiration == null) {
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
    try {
      final documents = <Map<String, String>>[];
      var i = 0;
      for (final type in _requises) {
        setState(() => _etape = 'Envoi des photos (${++i}/${_requises.length})…');
        final chemin = await service.envoyerPhoto(emfId: widget.fiche.emfId, dossierId: dossierId, type: type, nom: _photos[type]!.nom, octets: _photos[type]!.octets);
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
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          sectionTitle(widget.niveau == 2 ? 'Vérifier mon identité (niveau 2)' : 'Passer au niveau 3'),
          appLabel('Type de pièce'),
          DropdownButtonFormField<String>(
            initialValue: _typePiece,
            isExpanded: true,
            decoration: appInputDecoration(''),
            items: [for (final e in typesPiece.entries) DropdownMenuItem(value: e.key, child: Text(e.value))],
            onChanged: _occupe ? null : (v) => setState(() => _typePiece = v ?? 'CNI'),
          ),
          vGap(12),
          appTextField('Numéro de la pièce', controller: _numero, capitalization: TextCapitalization.characters, maxLength: 40, enabled: !_occupe,
              validator: (v) => (v == null || v.trim().length < 3) ? 'Numéro obligatoire' : null),
          Row(children: [
            Expanded(child: _date('Délivrée le (facultatif)', _delivrance, () => _choisirDate(expiration: false))),
            const SizedBox(width: 10),
            Expanded(child: _date('Expire le', _expiration, () => _choisirDate(expiration: true))),
          ]),
          sectionTitle('Photos'),
          const Text('Photo nette, entière, sans reflet. Pour le selfie : visage découvert, bien éclairé.',
              style: TextStyle(color: AppColors.muted, fontSize: 11)),
          vGap(8),
          for (final type in _requises) _photo(type),
          vGap(8),
          appErreur(_erreur),
          if (_etape != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Row(children: [
                const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)),
                const SizedBox(width: 10),
                Text(_etape!, style: const TextStyle(fontSize: 12)),
              ]),
            ),
          appButton(_occupe ? 'Envoi en cours…' : 'Envoyer mon dossier', onPressed: _occupe ? null : _envoyer),
        ]),
      );

  Widget _date(String libelle, DateTime? valeur, VoidCallback choisir) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        appLabel(libelle),
        OutlinedButton(
          onPressed: _occupe ? null : choisir,
          style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
          child: Text(valeur == null ? 'Choisir' : jourLisible(valeur)),
        ),
      ]);

  Widget _photo(String type) {
    final f = _photos[type];
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: appCard(
        Row(children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(8),
            child: SizedBox(
              width: 64,
              height: 48,
              child: f == null
                  ? Container(color: const Color(0xFFF0F5FB), child: Icon(type == 'SELFIE' ? Icons.face_outlined : Icons.credit_card, color: AppColors.blue))
                  : Image.memory(f.octets, fit: BoxFit.cover),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(child: Text(libellesPhoto[type]!, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13))),
          TextButton.icon(
            onPressed: _occupe ? null : () => _photographier(type),
            icon: Icon(f == null ? Icons.photo_camera_outlined : Icons.refresh, size: 18),
            label: Text(f == null ? 'Ajouter' : 'Reprendre'),
          ),
        ]),
        padding: const EdgeInsets.all(10),
      ),
    );
  }
}
