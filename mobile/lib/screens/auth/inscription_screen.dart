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
  int _etape = 0;
  final _defilement = ScrollController();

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
    _defilement.dispose();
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
      builder: (c, defilement) => ListView(
        controller: defilement,
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 32),
        children: [
          Text(
            d.titre,
            style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: AppColors.navy),
          ),
          Text('Version ${d.version}', style: const TextStyle(color: AppColors.muted, fontSize: 12)),
          vGap(14),
          SelectableText(d.contenu, style: const TextStyle(fontSize: 13, height: 1.45)),
        ],
      ),
    ),
  );

  static const _noms = ['Votre compte', 'Votre identité', 'Finaliser'];

  /// Passe à l'étape suivante si celle-ci est complète.
  void _suivant() {
    setState(() => _erreur = null);
    if (!_form.currentState!.validate()) return;
    if (_etape == 1) {
      String? e;
      if (_naissance == null) {
        e = 'Indiquez votre date de naissance.';
      } else if (age(_naissance!, DateTime.now()) < majorite) {
        e = 'Il faut avoir au moins $majorite ans pour ouvrir un compte.';
      }
      if (e != null) {
        setState(() => _erreur = e);
        return;
      }
    }
    _allerA(_etape + 1);
  }

  void _allerA(int etape) {
    FocusScope.of(context).unfocus();
    setState(() {
      _etape = etape;
      _erreur = null;
    });
    if (_defilement.hasClients) _defilement.jumpTo(0);
  }

  /// Retour : étape précédente, ou sortie du formulaire à la première étape.
  VoidCallback? get _retour {
    if (_occupe) return null;
    if (_etape > 0) return () => _allerA(_etape - 1);
    return widget.onRetour;
  }

  (String, String, String) get _titres => switch (_etape) {
    0 => (
      'Ouvrez votre ',
      'compte',
      _google ? 'Indiquez le numéro de votre mobile money.' : 'Avec Google, ou avec votre numéro et un mot de passe.',
    ),
    1 => ('Parlez-nous de ', 'vous', 'Écrivez comme sur votre pièce d’identité.'),
    _ => ('Presque ', 'terminé', 'Choisissez votre établissement et acceptez les conditions.'),
  };

  @override
  Widget build(BuildContext context) => FutureBuilder(
    future: _chargement,
    builder: (context, s) {
      final (titre, motCle, sousTitre) = _titres;
      Widget page({Widget? entete, required List<Widget> enfants}) => PopScope(
        canPop: _etape == 0,
        onPopInvokedWithResult: (sorti, _) {
          if (!sorti && !_occupe && _etape > 0) _allerA(_etape - 1);
        },
        child: PageMarque(
          titre: titre,
          motCle: motCle,
          sousTitre: sousTitre,
          onRetour: _retour,
          defilement: _defilement,
          action: _google ? TextButton(onPressed: _occupe ? null : ClientService.instance.deconnecter, child: const Text('Annuler')) : null,
          entete: entete,
          enfants: enfants,
        ),
      );
      if (s.connectionState != ConnectionState.done) {
        return page(
          enfants: [
            const Padding(
              padding: EdgeInsets.only(top: 40),
              child: Center(child: CircularProgressIndicator()),
            ),
          ],
        );
      }
      if (s.hasError) {
        return page(
          enfants: [
            ErreurMarque('${s.error}'),
            BoutonMarque('Réessayer', onPressed: () => setState(() => _chargement = _charger())),
          ],
        );
      }
      final (emf, documents) = s.data!;
      if (emf.isEmpty || documents.length < 2) {
        return page(
          enfants: const [
            EmptyState(
              icon: Icons.hourglass_empty,
              title: 'Inscriptions bientôt ouvertes',
              message: 'Aucun établissement n’accepte encore d’inscriptions dans l’application. Réessayez plus tard.',
            ),
          ],
        );
      }
      final contenu = switch (_etape) {
        0 => _etapeCompte(),
        1 => _etapeIdentite(),
        _ => _etapeFinaliser(emf, documents),
      };
      return page(
        entete: EtapesMarque(etape: _etape, noms: _noms),
        enfants: [
          Form(
            key: _form,
            child: AnimatedSwitcher(
              duration: const Duration(milliseconds: 280),
              transitionBuilder: (enfant, animation) => FadeTransition(
                opacity: animation,
                child: SlideTransition(
                  position: Tween(begin: const Offset(0.06, 0), end: Offset.zero).animate(animation),
                  child: enfant,
                ),
              ),
              layoutBuilder: (actuel, anciens) => Stack(
                alignment: Alignment.topCenter,
                children: [
                  ...anciens.map((a) => Positioned(left: 0, right: 0, top: 0, child: a)),
                  ?actuel,
                ],
              ),
              child: KeyedSubtree(
                key: ValueKey(_etape),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: contenu),
              ),
            ),
          ),
          if (widget.onConnexion != null) ...[
            const SizedBox(height: 8),
            LienMarque(question: 'J’ai déjà un compte :', action: 'me connecter', onPressed: _occupe ? null : widget.onConnexion),
          ],
        ],
      );
    },
  );

  Widget get _modeTest => modeEmulateurs
      ? Padding(
          padding: const EdgeInsets.only(bottom: 18),
          child: Align(
            alignment: Alignment.centerLeft,
            child: appPill('MODE TEST · émulateurs ${hoteEmulateurs()}', color: const Color(0xFFB26A00)),
          ),
        )
      : const SizedBox.shrink();

  List<Widget> _etapeCompte() => [
    _modeTest,
    if (_google)
      _Encadre(icone: Icons.verified_user_outlined, texte: 'Connecté avec Google : ${widget.emailGoogle}')
    else ...[
      BoutonGoogle(onPressed: _occupe ? null : _avecGoogle),
      const SeparateurMarque('ou avec votre numéro'),
    ],
    if (_google) const SizedBox(height: 20),
    ChampMarque(
      'Numéro de téléphone',
      controller: _numero,
      indication: '06 123 45 67',
      icone: Icons.phone_iphone,
      type: TextInputType.phone,
      autofillHints: const [AutofillHints.telephoneNumber],
      validator: (v) => normaliserMobile(v ?? '') == null ? 'Numéro MTN ou Airtel à 9 chiffres (06…, 05…, 04…).' : null,
      aide: _google
          ? 'Votre numéro mobile money. Votre établissement le confirmera avec vous avant d’ouvrir votre compte.'
          : 'Il vous servira à vous connecter, et pour le mobile money. Votre établissement le confirmera avec vous avant d’ouvrir votre compte.',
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
    const SizedBox(height: 8),
    ErreurMarque(_erreur),
    BoutonMarque('Continuer', onPressed: _suivant, occupe: _occupe),
  ];

  List<Widget> _etapeIdentite() => [
    ChampMarque(
      'Nom',
      controller: _nom,
      icone: Icons.badge_outlined,
      majuscules: TextCapitalization.characters,
      validator: _obligatoire,
      longueurMax: 80,
    ),
    ChampMarque(
      'Prénoms',
      controller: _prenoms,
      icone: Icons.person_outline,
      majuscules: TextCapitalization.words,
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
    const SizedBox(height: 16),
    const LibelleMarque('Sexe (facultatif)'),
    Row(
      children: [
        Expanded(
          child: _Option(texte: 'Femme', choisi: _sexe == 'F', onTap: () => setState(() => _sexe = _sexe == 'F' ? null : 'F')),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: _Option(texte: 'Homme', choisi: _sexe == 'M', onTap: () => setState(() => _sexe = _sexe == 'M' ? null : 'M')),
        ),
      ],
    ),
    const SizedBox(height: 16),
    ChampMarque(
      'Ville',
      controller: _ville,
      icone: Icons.location_city_outlined,
      majuscules: TextCapitalization.words,
      validator: _obligatoire,
      longueurMax: 80,
    ),
    ChampMarque(
      'Quartier (facultatif)',
      controller: _quartier,
      icone: Icons.place_outlined,
      majuscules: TextCapitalization.words,
      longueurMax: 80,
    ),
    ChampMarque(
      'Profession (facultatif)',
      controller: _profession,
      icone: Icons.work_outline,
      majuscules: TextCapitalization.sentences,
      longueurMax: 80,
    ),
    const SizedBox(height: 8),
    ErreurMarque(_erreur),
    BoutonMarque('Continuer', onPressed: _suivant, occupe: _occupe),
  ];

  List<Widget> _etapeFinaliser(List<EmfPublic> emf, Map<String, DocumentLegal> documents) => [
    const LibelleMarque('Votre établissement'),
    DropdownButtonFormField<String>(
      initialValue: _emfId,
      isExpanded: true,
      borderRadius: BorderRadius.circular(16),
      decoration: decorationMarque(indication: 'Choisir', icone: Icons.account_balance_outlined),
      items: [
        for (final e in emf)
          DropdownMenuItem(
            value: e.id,
            child: Text('${e.sigle} · ${e.raisonSociale}${e.ville != null ? ' (${e.ville})' : ''}', overflow: TextOverflow.ellipsis),
          ),
      ],
      onChanged: (v) => setState(() => _emfId = v),
    ),
    const AideMarque('Votre argent sera détenu par cet établissement agréé.'),
    const SizedBox(height: 16),
    ChampMarque(
      'Code de parrainage (facultatif)',
      controller: _parrainage,
      icone: Icons.card_giftcard_outlined,
      majuscules: TextCapitalization.characters,
      longueurMax: 20,
      validator: (v) => (v == null || v.trim().isEmpty || RegExp(r'^[A-Za-z0-9]{3,20}$').hasMatch(v.trim())) ? null : 'Code invalide',
    ),
    const LibelleMarque('Conditions'),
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
                  child: const Text(
                    'Lire le texte',
                    style: TextStyle(color: Marque.bleu, fontWeight: FontWeight.w600),
                  ),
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
    BoutonMarque('Ouvrir mon compte', onPressed: () => _envoyer(documents), occupe: _occupe),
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
          child: Text(
            texte,
            style: const TextStyle(fontWeight: FontWeight.w600, color: Marque.bleuTitre),
          ),
        ),
      ],
    ),
  );
}

/// Choix exclusif en forme de pilule (Femme / Homme).
class _Option extends StatelessWidget {
  final String texte;
  final bool choisi;
  final VoidCallback onTap;
  const _Option({required this.texte, required this.choisi, required this.onTap});
  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    selected: choisi,
    child: Material(
      color: choisi ? const Color(0xFFE8EEFC) : const Color(0xFFF3F5FA),
      shape: StadiumBorder(side: BorderSide(color: choisi ? Marque.bleu : Colors.transparent, width: 1.6)),
      child: InkWell(
        customBorder: const StadiumBorder(),
        onTap: onTap,
        child: SizedBox(
          height: 50,
          child: Center(
            child: Text(
              texte,
              style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: choisi ? Marque.bleu : const Color(0xFF17243A)),
            ),
          ),
        ),
      ),
    ),
  );
}
