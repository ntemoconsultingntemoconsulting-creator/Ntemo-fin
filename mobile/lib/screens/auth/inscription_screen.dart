import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/anti_robot.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/champ_mot_de_passe.dart';
import '../../models/client.dart';
import '../../services/client_service.dart';
import '../../services/environnement.dart';
import '../../services/regles.dart';
import 'connexion_screen.dart';

/// Ouverture du compte : numéro de téléphone, mot de passe (sauf avec Google), choix de l'EMF,
/// identité, acceptation des conditions publiées et test « je ne suis pas un robot ». Pas de code
/// SMS : l'EMF confirmera le numéro avec le client avant d'ouvrir son compte d'épargne. Le serveur
/// crée la fiche (niveau 1 : inscrit) et enregistre les consentements ; la porte d'entrée bascule
/// alors sur l'application.
class InscriptionScreen extends StatefulWidget {
  /// Adresse du compte Google avec lequel le client vient de se connecter ; null : il choisit un
  /// mot de passe.
  final String? emailGoogle;

  /// Retour à la présentation (visiteur). Avec Google, « Annuler » déconnecte.
  final VoidCallback? onRetour;
  final VoidCallback? onConnexion;

  /// Établissements et conditions à accepter (remplacé dans les tests, sans serveur).
  final Future<(List<EmfPublic>, Map<String, DocumentLegal>)> Function()? charger;
  const InscriptionScreen({super.key, this.emailGoogle, this.onRetour, this.onConnexion, this.charger});
  @override
  State<InscriptionScreen> createState() => _InscriptionScreenState();
}

class _InscriptionScreenState extends State<InscriptionScreen> {
  final _form = GlobalKey<FormState>();
  final _numero = TextEditingController();
  final _motDePasse = TextEditingController();
  final _confirmation = TextEditingController();
  final _robot = ControleurAntiRobot();
  String? _jeton;
  final _nom = TextEditingController();
  final _prenoms = TextEditingController();
  final _ville = TextEditingController(text: 'Brazzaville');
  final _quartier = TextEditingController();
  final _profession = TextEditingController();
  final _parrainage = TextEditingController();

  late Future<(List<EmfPublic>, Map<String, DocumentLegal>)> _chargement;
  String? _emfId;
  DateTime? _naissance;
  String? _sexe;
  final _acceptes = <String>{};
  bool _occupe = false;
  String? _erreur;

  @override
  void initState() {
    super.initState();
    _chargement = _charger();
  }

  Future<(List<EmfPublic>, Map<String, DocumentLegal>)> _charger() async {
    if (widget.charger != null) {
      final r = await widget.charger!();
      if (r.$1.length == 1) _emfId = r.$1.first.id;
      return r;
    }
    final r = await Future.wait([ClientService.instance.emfDisponibles(), ClientService.instance.documentsInscription()]);
    final emf = r[0] as List<EmfPublic>;
    if (emf.length == 1) _emfId = emf.first.id;
    return (emf, r[1] as Map<String, DocumentLegal>);
  }

  @override
  void dispose() {
    for (final c in [_numero, _motDePasse, _confirmation, _nom, _prenoms, _ville, _quartier, _profession, _parrainage]) {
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

  bool get _google => widget.emailGoogle != null;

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

  Future<void> _envoyer(Map<String, DocumentLegal> documents) async {
    setState(() => _erreur = null);
    if (!_form.currentState!.validate()) return;
    String? e;
    final telephone = normaliserMobile(_numero.text);
    if (telephone == null) {
      e = 'Numéro invalide : un numéro MTN ou Airtel à 9 chiffres (06…, 05…, 04…).';
    } else if (_emfId == null) {
      e = 'Choisissez votre établissement.';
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
    setState(() => _occupe = true);
    try {
      final formulaire = {
        'telephone': telephone,
        'turnstile': _jeton,
        'emf_id': _emfId,
        'nom': _nom.text.trim(),
        'prenoms': _prenoms.text.trim(),
        'date_naissance': jourIso(_naissance!),
        'sexe': _sexe,
        'ville': _ville.text.trim(),
        'quartier': _quartier.text.trim(),
        'profession': _profession.text.trim(),
        'langue': 'fr',
        'code_parrainage': _parrainage.text.trim(),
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
          builder: (c, defilement) => ListView(controller: defilement, padding: const EdgeInsets.fromLTRB(20, 0, 20, 32), children: [
            Text(d.titre, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: AppColors.navy)),
            Text('Version ${d.version}', style: const TextStyle(color: AppColors.muted, fontSize: 12)),
            vGap(14),
            SelectableText(d.contenu, style: const TextStyle(fontSize: 13, height: 1.45)),
          ]),
        ),
      );

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(
          title: const Text('Ouvrir mon compte', style: TextStyle(fontWeight: FontWeight.w700, color: AppColors.navy)),
          leading: widget.onRetour == null ? null : IconButton(tooltip: 'Retour', onPressed: widget.onRetour, icon: const Icon(Icons.arrow_back)),
          automaticallyImplyLeading: false,
          actions: [if (_google) TextButton(onPressed: ClientService.instance.deconnecter, child: const Text('Annuler'))],
        ),
        body: SafeArea(
          child: FutureBuilder(
            future: _chargement,
            builder: (context, s) {
              if (s.connectionState != ConnectionState.done) return const Center(child: CircularProgressIndicator());
              if (s.hasError) {
                return Padding(
                  padding: const EdgeInsets.all(20),
                  child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                    appErreur('${s.error}'),
                    OutlinedButton(onPressed: () => setState(() => _chargement = _charger()), child: const Text('Réessayer')),
                  ]),
                );
              }
              final (emf, documents) = s.data!;
              if (emf.isEmpty || documents.length < 2) {
                return const EmptyState(
                  icon: Icons.hourglass_empty,
                  title: 'Inscriptions bientôt ouvertes',
                  message: 'Aucun établissement n’accepte encore d’inscriptions dans l’application. Réessayez plus tard.',
                );
              }
              return Form(
                key: _form,
                child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 24), children: [
                  if (_google)
                    appCard(Row(children: [
                      const Icon(Icons.verified_user_outlined, color: AppColors.green),
                      const SizedBox(width: 10),
                      Expanded(child: Text('Connecté avec Google : ${widget.emailGoogle}',
                          style: const TextStyle(fontWeight: FontWeight.w600, color: AppColors.navy))),
                    ])),
                  if (modeEmulateurs) Align(alignment: Alignment.centerLeft, child: appPill('MODE TEST · émulateurs ${hoteEmulateurs()}', color: const Color(0xFFB26A00))),
                  if (!_google) ...[
                    vGap(4),
                    BoutonGoogle(onPressed: _occupe ? null : _avecGoogle),
                    vGap(10),
                    const Row(children: [
                      Expanded(child: Divider()),
                      Padding(padding: EdgeInsets.symmetric(horizontal: 10), child: Text('ou remplissez le formulaire', style: TextStyle(color: AppColors.muted, fontSize: 12))),
                      Expanded(child: Divider()),
                    ]),
                  ],
                  sectionTitle(_google ? 'Votre numéro' : 'Votre numéro et votre mot de passe'),
                  appTextField('Numéro de téléphone', controller: _numero, hint: '06 123 45 67', type: TextInputType.phone,
                      autofillHints: const [AutofillHints.telephoneNumber],
                      validator: (v) => normaliserMobile(v ?? '') == null ? 'Numéro MTN ou Airtel à 9 chiffres (06…, 05…, 04…).' : null),
                  Text(
                      _google
                          ? 'Votre numéro mobile money. Votre établissement le confirmera avec vous avant d’ouvrir votre compte.'
                          : 'Il vous servira à vous connecter, et pour le mobile money. Votre établissement le confirmera avec vous avant d’ouvrir votre compte.',
                      style: const TextStyle(color: AppColors.muted, fontSize: 11)),
                  vGap(12),
                  if (!_google) ...[
                    ChampMotDePasse(
                      libelle: 'Mot de passe',
                      controller: _motDePasse,
                      nouveau: true,
                      aide: 'Au moins $motDePasseMin caractères, avec une lettre et un chiffre.',
                      validator: (v) => erreurMotDePasse(v ?? ''),
                    ),
                    ChampMotDePasse(
                      libelle: 'Confirmez le mot de passe',
                      controller: _confirmation,
                      nouveau: true,
                      validator: (v) => v != _motDePasse.text ? 'Les deux mots de passe sont différents.' : null,
                    ),
                  ],
                  sectionTitle('Votre établissement'),
                  DropdownButtonFormField<String>(
                    initialValue: _emfId,
                    isExpanded: true,
                    decoration: appInputDecoration('Choisir'),
                    items: [
                      for (final e in emf)
                        DropdownMenuItem(value: e.id, child: Text('${e.sigle} · ${e.raisonSociale}${e.ville != null ? ' (${e.ville})' : ''}', overflow: TextOverflow.ellipsis)),
                    ],
                    onChanged: (v) => setState(() => _emfId = v),
                  ),
                  const Padding(
                    padding: EdgeInsets.only(top: 6),
                    child: Text('Votre argent sera détenu par cet établissement agréé.', style: TextStyle(color: AppColors.muted, fontSize: 11)),
                  ),
                  sectionTitle('Votre identité'),
                  const Text('Écrivez comme sur votre pièce d’identité.', style: TextStyle(color: AppColors.muted, fontSize: 11)),
                  vGap(8),
                  appTextField('Nom', controller: _nom, capitalization: TextCapitalization.characters, validator: _obligatoire, maxLength: 80),
                  appTextField('Prénoms', controller: _prenoms, capitalization: TextCapitalization.words, validator: _obligatoire, maxLength: 120),
                  appLabel('Date de naissance'),
                  OutlinedButton.icon(
                    onPressed: _choisirNaissance,
                    icon: const Icon(Icons.cake_outlined),
                    label: Text(_naissance == null ? 'Choisir la date' : jourLisible(_naissance!)),
                    style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48), alignment: Alignment.centerLeft),
                  ),
                  vGap(12),
                  appLabel('Sexe (facultatif)'),
                  SegmentedButton<String?>(
                    segments: const [
                      ButtonSegment(value: 'F', label: Text('Femme')),
                      ButtonSegment(value: 'M', label: Text('Homme')),
                    ],
                    selected: {_sexe},
                    emptySelectionAllowed: true,
                    onSelectionChanged: (s) => setState(() => _sexe = s.isEmpty ? null : s.first),
                  ),
                  vGap(12),
                  appTextField('Ville', controller: _ville, capitalization: TextCapitalization.words, validator: _obligatoire, maxLength: 80),
                  appTextField('Quartier (facultatif)', controller: _quartier, capitalization: TextCapitalization.words, maxLength: 80),
                  appTextField('Profession (facultatif)', controller: _profession, capitalization: TextCapitalization.sentences, maxLength: 80),
                  appTextField('Code de parrainage (facultatif)', controller: _parrainage, capitalization: TextCapitalization.characters, maxLength: 20,
                      validator: (v) => (v == null || v.trim().isEmpty || RegExp(r'^[A-Za-z0-9]{3,20}$').hasMatch(v.trim())) ? null : 'Code invalide'),
                  sectionTitle('Conditions'),
                  for (final type in ['CGU', 'CONFIDENTIALITE'])
                    CheckboxListTile(
                      key: Key('accepter-$type'),
                      contentPadding: EdgeInsets.zero,
                      controlAffinity: ListTileControlAffinity.leading,
                      value: _acceptes.contains(type),
                      onChanged: (v) => setState(() => v == true ? _acceptes.add(type) : _acceptes.remove(type)),
                      title: Text('J’accepte : ${documents[type]!.titre} (v${documents[type]!.version})', style: const TextStyle(fontSize: 13)),
                      subtitle: Align(
                        alignment: Alignment.centerLeft,
                        child: TextButton(onPressed: () => _lire(documents[type]!), child: const Text('Lire le texte')),
                      ),
                    ),
                  sectionTitle('Vérification'),
                  AntiRobot(action: 'inscription', controleur: _robot, surJeton: (j) => setState(() => _jeton = j)),
                  vGap(12),
                  appErreur(_erreur),
                  appButton(_occupe ? 'Ouverture…' : 'Ouvrir mon compte', onPressed: _occupe ? null : () => _envoyer(documents)),
                  if (widget.onConnexion != null)
                    Center(child: TextButton(onPressed: _occupe ? null : widget.onConnexion, child: const Text('J’ai déjà un compte : me connecter'))),
                ]),
              );
            },
          ),
        ),
      );
}
