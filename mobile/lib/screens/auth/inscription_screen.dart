import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/anti_robot.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/champ_mot_de_passe.dart';
import '../../core/widgets/formulaire_marque.dart';
import '../../core/widgets/marque.dart';
import '../../models/client.dart';
import '../../services/client_service.dart';
import '../../services/environnement.dart';
import '../../services/regles.dart';

/// Création du compte, en un écran court : numéro de téléphone, mot de passe (ou Google), prénom,
/// date de naissance, code de parrainage (facultatif), conditions et test « je ne suis pas un
/// robot ». Le client entre ensuite dans l'application (niveau 1 : inscrit). L'établissement et
/// l'identité complète sont demandés plus tard, avec la pièce d'identité, quand il ouvre son compte
/// d'épargne. Pas de code SMS : le numéro est relu par le client, puis confirmé par l'EMF.
class InscriptionScreen extends StatefulWidget {
  /// Adresse du compte Google avec lequel le client vient de se connecter ; null : il choisit un
  /// mot de passe.
  final String? emailGoogle;

  /// Retour à la présentation (visiteur). Avec Google, « Annuler » déconnecte.
  final VoidCallback? onRetour;
  final VoidCallback? onConnexion;

  /// Conditions à accepter (remplacé dans les tests, sans serveur).
  final Future<Map<String, DocumentLegal>> Function()? charger;
  const InscriptionScreen({super.key, this.emailGoogle, this.onRetour, this.onConnexion, this.charger});
  @override
  State<InscriptionScreen> createState() => _InscriptionScreenState();
}

class _InscriptionScreenState extends State<InscriptionScreen> {
  final _form = GlobalKey<FormState>();
  final _numero = TextEditingController();
  final _motDePasse = TextEditingController();
  final _confirmation = TextEditingController();
  final _prenom = TextEditingController();
  final _parrainage = TextEditingController();
  final _robot = ControleurAntiRobot();
  String? _jeton;

  late Future<Map<String, DocumentLegal>> _chargement;
  DateTime? _naissance;
  bool _avecParrainage = false;
  final _acceptes = <String>{};
  bool _occupe = false;
  String? _erreur;

  @override
  void initState() {
    super.initState();
    _chargement = _charger();
  }

  Future<Map<String, DocumentLegal>> _charger() async =>
      widget.charger != null ? await widget.charger!() : await ClientService.instance.documentsInscription();

  @override
  void dispose() {
    for (final c in [_numero, _motDePasse, _confirmation, _prenom, _parrainage]) {
      c.dispose();
    }
    super.dispose();
  }

  String? _obligatoire(String? v) => (v == null || v.trim().isEmpty) ? 'Champ obligatoire' : null;

  bool get _google => widget.emailGoogle != null;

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

  /// Visiteur qui préfère Google : après la connexion, la porte d'entrée rouvre ce formulaire
  /// (sans mot de passe).
  Future<void> _avecGoogle() async {
    setState(() {
      _occupe = true;
      _erreur = null;
    });
    try {
      await ClientService.instance.connexionGoogle();
    } on ErreurApp catch (x) {
      if (mounted) setState(() => _erreur = x.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  /// Sans SMS, un numéro mal saisi ne se rattrape pas seul : le client le relit avant l'envoi.
  Future<bool> _numeroConfirme(String e164) async {
    final r = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        backgroundColor: Colors.white,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
        title: const Text('Vérifiez votre numéro', style: TextStyle(fontWeight: FontWeight.w800, color: Marque.bleuTitre)),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              telephoneLisible(e164),
              style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: Marque.bleu, letterSpacing: 0.5),
            ),
            const SizedBox(height: 12),
            const Text(
              'C’est avec ce numéro que vous vous connecterez, et que votre établissement vous contactera. Est-il exact ?',
              style: TextStyle(color: Marque.texte, height: 1.4),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Modifier')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Marque.bleu),
            onPressed: () => Navigator.pop(c, true),
            child: const Text('Oui, c’est mon numéro'),
          ),
        ],
      ),
    );
    return r ?? false;
  }

  Future<void> _envoyer(Map<String, DocumentLegal> documents) async {
    setState(() => _erreur = null);
    if (!_form.currentState!.validate()) return;
    String? e;
    final telephone = normaliserMobile(_numero.text);
    if (telephone == null) {
      e = 'Numéro invalide : un numéro MTN ou Airtel à 9 chiffres (06…, 05…, 04…).';
    } else if (_naissance == null) {
      e = 'Indiquez votre date de naissance.';
    } else if (age(_naissance!, DateTime.now()) < majorite) {
      e = 'Il faut avoir au moins $majorite ans pour ouvrir un compte.';
    } else if (!documents.keys.every(_acceptes.contains)) {
      e = 'Lisez et acceptez les conditions générales et la politique de confidentialité.';
    } else if (_jeton == null) {
      e = 'Confirmez que vous n’êtes pas un robot.';
    }
    if (e != null) {
      setState(() => _erreur = e);
      return;
    }
    if (!await _numeroConfirme(telephone!)) return;
    setState(() => _occupe = true);
    try {
      final formulaire = {
        'telephone': telephone,
        'turnstile': _jeton,
        'prenoms': _prenom.text.trim(),
        'date_naissance': jourIso(_naissance!),
        'langue': 'fr',
        'code_parrainage': _avecParrainage ? _parrainage.text.trim() : '',
        'acceptations': {for (final d in documents.values) d.type: d.id},
      };
      if (_google) {
        await ClientService.instance.inscrire(formulaire);
      } else {
        await ClientService.instance.creerCompte({...formulaire, 'mot_de_passe': _motDePasse.text});
      }
      // La fiche apparaît dans Firestore : la porte d'entrée ouvre l'application.
    } on ErreurApp catch (x) {
      if (mounted) {
        setState(() => _erreur = x.message);
        // Un jeton anti-robot ne sert qu'une fois.
        _jeton = null;
        _robot.relancer();
      }
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  void _lire(DocumentLegal d) => showModalBottomSheet(
        context: context,
        isScrollControlled: true,
        showDragHandle: true,
        builder: (c) => DraggableScrollableSheet(
          expand: false,
          initialChildSize: .85,
          builder: (c, defilement) => ListView(
            controller: defilement,
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 32),
            children: [
              Text(d.titre, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: AppColors.navy)),
              Text('Version ${d.version}', style: const TextStyle(color: AppColors.muted, fontSize: 12)),
              vGap(14),
              SelectableText(d.contenu, style: const TextStyle(fontSize: 13, height: 1.45)),
            ],
          ),
        ),
      );

  @override
  Widget build(BuildContext context) => FutureBuilder(
        future: _chargement,
        builder: (context, s) {
          Widget page(List<Widget> enfants) => PageMarque(
                titre: 'Créez votre ',
                motCle: 'compte',
                sousTitre: 'En moins d’une minute. Vous ouvrirez ensuite votre compte d’épargne depuis l’application.',
                onRetour: _occupe ? null : widget.onRetour,
                action: _google
                    ? TextButton(onPressed: _occupe ? null : ClientService.instance.deconnecter, child: const Text('Annuler'))
                    : null,
                enfants: [
                  ...enfants,
                  // Même quand l'inscription est indisponible, le client déjà inscrit peut se connecter.
                  if (widget.onConnexion != null) ...[
                    const SizedBox(height: 8),
                    LienMarque(question: 'J’ai déjà un compte :', action: 'me connecter', onPressed: _occupe ? null : widget.onConnexion),
                  ],
                ],
              );
          if (s.connectionState != ConnectionState.done) {
            return page([const Padding(padding: EdgeInsets.only(top: 40), child: Center(child: CircularProgressIndicator()))]);
          }
          if (s.hasError) {
            return page([
              ErreurMarque('${s.error}'),
              BoutonMarque('Réessayer', onPressed: () => setState(() => _chargement = _charger())),
            ]);
          }
          final documents = s.data!;
          if (documents.length < 2) {
            return page(const [
              EmptyState(
                icon: Icons.hourglass_empty,
                title: 'Inscriptions bientôt ouvertes',
                message: 'Les conditions d’utilisation ne sont pas encore publiées. Réessayez plus tard.',
              ),
            ]);
          }
          return page([
            AutofillGroup(
              child: Form(
                key: _form,
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: _champs(documents)),
              ),
            ),
          ]);
        },
      );

  List<Widget> _champs(Map<String, DocumentLegal> documents) => [
        if (modeEmulateurs)
          Padding(
            padding: const EdgeInsets.only(bottom: 18),
            child: Align(
              alignment: Alignment.centerLeft,
              child: appPill('MODE TEST · émulateurs ${hoteEmulateurs()}', color: const Color(0xFFB26A00)),
            ),
          ),
        if (_google) ...[
          _Encadre(icone: Icons.verified_user_outlined, texte: 'Connecté avec Google : ${widget.emailGoogle}'),
          const SizedBox(height: 20),
        ] else ...[
          BoutonGoogle(onPressed: _occupe ? null : _avecGoogle),
          const SeparateurMarque('ou avec votre numéro'),
        ],
        ChampMarque(
          'Numéro de téléphone',
          controller: _numero,
          indication: '06 123 45 67',
          icone: Icons.phone_iphone,
          type: TextInputType.phone,
          autofillHints: const [AutofillHints.telephoneNumber],
          validator: (v) => normaliserMobile(v ?? '') == null ? 'Numéro MTN ou Airtel à 9 chiffres (06…, 05…, 04…).' : null,
          aide: _google ? 'Votre numéro mobile money.' : 'Il vous servira à vous connecter, et pour le mobile money.',
        ),
        if (!_google) ...[
          ChampMotDePasse(
            libelle: 'Mot de passe',
            controller: _motDePasse,
            nouveau: true,
            marque: true,
            aide: 'Au moins $motDePasseMin caractères, avec une lettre et un chiffre.',
            validator: (v) => erreurMotDePasse(v ?? ''),
          ),
          ChampMotDePasse(
            libelle: 'Confirmez le mot de passe',
            controller: _confirmation,
            nouveau: true,
            marque: true,
            validator: (v) => v != _motDePasse.text ? 'Les deux mots de passe sont différents.' : null,
          ),
        ],
        ChampMarque(
          'Prénom',
          controller: _prenom,
          icone: Icons.person_outline,
          majuscules: TextCapitalization.words,
          autofillHints: const [AutofillHints.givenName],
          validator: _obligatoire,
          longueurMax: 120,
        ),
        const LibelleMarque('Date de naissance'),
        ChampTouche(
          icone: Icons.cake_outlined,
          texte: _naissance == null ? 'Choisir la date' : jourLisible(_naissance!),
          vide: _naissance == null,
          onTap: _choisirNaissance,
        ),
        const AideMarque('Elle vous sera demandée si vous oubliez votre mot de passe.'),
        const SizedBox(height: 12),
        if (_avecParrainage)
          ChampMarque(
            'Code de parrainage',
            controller: _parrainage,
            icone: Icons.card_giftcard_outlined,
            majuscules: TextCapitalization.characters,
            longueurMax: 20,
            validator: (v) => (v == null || v.trim().isEmpty || RegExp(r'^[A-Za-z0-9]{3,20}$').hasMatch(v.trim())) ? null : 'Code invalide',
          )
        else
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              onPressed: () => setState(() => _avecParrainage = true),
              icon: const Icon(Icons.card_giftcard_outlined, size: 20),
              label: const Text('J’ai un code de parrainage', style: TextStyle(fontWeight: FontWeight.w600)),
              style: TextButton.styleFrom(foregroundColor: Marque.bleu, padding: EdgeInsets.zero),
            ),
          ),
        const SizedBox(height: 8),
        for (final type in ['CGU', 'CONFIDENTIALITE'])
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Material(
              color: const Color(0xFFF3F5FA),
              borderRadius: BorderRadius.circular(16),
              clipBehavior: Clip.antiAlias,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(4, 4, 8, 0),
                child: CheckboxListTile(
                  key: Key('accepter-$type'),
                  contentPadding: EdgeInsets.zero,
                  controlAffinity: ListTileControlAffinity.leading,
                  activeColor: Marque.bleu,
                  value: _acceptes.contains(type),
                  onChanged: (v) => setState(() => v == true ? _acceptes.add(type) : _acceptes.remove(type)),
                  title: Text(
                    'J’accepte : ${documents[type]!.titre} (v${documents[type]!.version})',
                    style: const TextStyle(fontSize: 14, color: Color(0xFF17243A)),
                  ),
                  subtitle: Align(
                    alignment: Alignment.centerLeft,
                    child: TextButton(
                      style: TextButton.styleFrom(padding: EdgeInsets.zero, minimumSize: const Size(0, 40)),
                      onPressed: () => _lire(documents[type]!),
                      child: const Text('Lire le texte', style: TextStyle(color: Marque.bleu, fontWeight: FontWeight.w600)),
                    ),
                  ),
                ),
              ),
            ),
          ),
        const SizedBox(height: 10),
        AntiRobot(action: 'inscription', controleur: _robot, surJeton: (j) => setState(() => _jeton = j)),
        const SizedBox(height: 16),
        ErreurMarque(_erreur),
        BoutonMarque('Créer mon compte', onPressed: () => _envoyer(documents), occupe: _occupe),
      ];
}

/// Encadré vert clair (« Connecté avec Google »).
class _Encadre extends StatelessWidget {
  final IconData icone;
  final String texte;
  const _Encadre({required this.icone, required this.texte});
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: const Color(0xFFEAF7E6), borderRadius: BorderRadius.circular(16)),
        child: Row(
          children: [
            Icon(icone, color: Marque.vertTexte),
            const SizedBox(width: 10),
            Expanded(
              child: Text(texte, style: const TextStyle(fontWeight: FontWeight.w600, color: Marque.bleuTitre)),
            ),
          ],
        ),
      );
}
