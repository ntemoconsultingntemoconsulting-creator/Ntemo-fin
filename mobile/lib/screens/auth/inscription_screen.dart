import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/anti_robot.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/champ_mot_de_passe.dart';
import '../../core/widgets/formulaire_marque.dart';
import '../../models/client.dart';
import '../../services/client_service.dart';
import '../../services/environnement.dart';
import '../../services/regles.dart';
import '../../core/app_icones.dart';

/// Inscription guidée : coordonnées, mot de passe (hors Google), puis consentements.
/// L’établissement et la pièce d’identité sont demandés à l’ouverture du compte d’épargne.
class InscriptionScreen extends StatefulWidget {
  /// Adresse du compte Google avec lequel le client vient de se connecter ; null : il choisit un
  /// mot de passe.
  final String? emailGoogle;

  /// Retour à la présentation (visiteur). Avec Google, « Annuler » déconnecte.
  final VoidCallback? onRetour;
  final VoidCallback? onConnexion;

  /// Conditions à accepter (remplacé dans les tests, sans serveur).
  final Future<Map<String, DocumentLegal>> Function()? charger;
  const InscriptionScreen({
    super.key,
    this.emailGoogle,
    this.onRetour,
    this.onConnexion,
    this.charger,
  });
  @override
  State<InscriptionScreen> createState() => _InscriptionScreenState();
}

class _InscriptionScreenState extends State<InscriptionScreen> {
  final _form = GlobalKey<FormState>();
  final _defilement = ScrollController();
  var _etape = 0;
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

  Future<Map<String, DocumentLegal>> _charger() async => widget.charger != null
      ? await widget.charger!()
      : await ClientService.instance.documentsInscription();

  /// Relit les conditions publiées (le bloc de setState ne doit pas renvoyer la Future).
  void _recharger() => setState(() {
    _chargement = _charger();
  });

  @override
  void dispose() {
    _defilement.dispose();
    for (final c in [
      _numero,
      _motDePasse,
      _confirmation,
      _prenom,
      _parrainage,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  String? _obligatoire(String? v) =>
      (v == null || v.trim().isEmpty) ? 'Champ obligatoire' : null;

  bool get _google => widget.emailGoogle != null;

  Future<void> _choisirNaissance() async {
    final aujourdhui = DateTime.now();
    final d = await showDatePicker(
      context: context,
      initialDate: _naissance ?? DateTime(aujourdhui.year - 25, 1, 1),
      firstDate: DateTime(aujourdhui.year - 110),
      lastDate: aujourdhui,
      initialEntryMode: DatePickerEntryMode.input,
      helpText: context.tr('Date de naissance', 'Date of birth'),
    );
    if (d != null && mounted) setState(() => _naissance = d);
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
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
        title: Text(
          'Vérifiez votre numéro',
          style: TextStyle(
            fontWeight: FontWeight.w800,
            color: Theme.of(c).colorScheme.onSurface,
          ),
        ),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              telephoneLisible(e164),
              style: TextStyle(
                fontSize: 24,
                fontWeight: FontWeight.w800,
                color: Theme.of(c).colorScheme.primary,
                letterSpacing: 0.5,
              ),
            ),
            const SizedBox(height: 12),
            Text(
              'C’est avec ce numéro que vous vous connecterez, et que votre établissement vous contactera. Est-il exact ?',
              style: TextStyle(color: Theme.of(c).colorScheme.onSurfaceVariant, height: 1.4),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(c, false),
            child: const Text('Modifier'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BoutonMarque.degrade.first, foregroundColor: Colors.white),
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
    if (!await _numeroConfirme(telephone!) || !mounted) return;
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
        await ClientService.instance.creerCompte({
          ...formulaire,
          'mot_de_passe': _motDePasse.text,
        });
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
            style: const TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.w800,
              color: AppColors.navy,
            ),
          ),
          Text(
            'Version ${d.version}',
            style: const TextStyle(color: AppColors.muted, fontSize: 12),
          ),
          vGap(14),
          SelectableText(
            d.contenu,
            style: const TextStyle(fontSize: 13, height: 1.45),
          ),
        ],
      ),
    ),
  );

  void _allerA(int etape) {
    FocusScope.of(context).unfocus();
    if (_defilement.hasClients) _defilement.jumpTo(0);
    setState(() {
      _etape = etape;
      _erreur = null;
      _jeton = null;
    });
  }

  void _retour() {
    if (_occupe) return;
    if (_etape > 0) {
      _allerA(_etape - 1);
    } else {
      widget.onRetour?.call();
    }
  }

  void _continuer() {
    setState(() => _erreur = null);
    if (!(_form.currentState?.validate() ?? false)) return;
    if (_etape == 0) {
      final naissance = _naissance;
      if (naissance == null || age(naissance, DateTime.now()) < majorite) {
        setState(
          () => _erreur = naissance == null
              ? context.tr(
                  'Indiquez votre date de naissance.',
                  'Enter your date of birth.',
                )
              : context.tr(
                  'Il faut avoir au moins $majorite ans pour ouvrir un compte.',
                  'You must be at least $majorite to open an account.',
                ),
        );
        return;
      }
    }
    _allerA(_etape + 1);
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: !_occupe && _etape == 0 && widget.onRetour == null,
    onPopInvokedWithResult: (aFerme, _) {
      if (!aFerme) _retour();
    },
    child: FutureBuilder(
      future: _chargement,
      builder: (context, s) {
        final noms = [
          context.tr('Vos informations', 'Your details'),
          if (!_google) context.tr('Votre mot de passe', 'Your password'),
          context.tr('Dernière vérification', 'Final checks'),
        ];
        final derniere = _etape == noms.length - 1;
        Widget page(List<Widget> enfants, {bool afficherEtapes = false}) =>
            PageMarque(
              icone: _etape == 0
                  ? AppIcones.pieceIdentite
                  : derniere
                  ? AppIcones.identite
                  : AppIcones.verrou,
              defilement: _defilement,
              titre: context.tr('Créez votre compte', 'Create your account'),
              sousTitre: afficherEtapes
                  ? null
                  : context.tr(
                      'Renseignez vos informations pour commencer.',
                      'Enter your details to get started.',
                    ),
              onRetour: _occupe || (_etape == 0 && widget.onRetour == null)
                  ? null
                  : _retour,
              action: _google
                  ? TextButton(
                      onPressed: _occupe
                          ? null
                          : ClientService.instance.deconnecter,
                      child: const Text('Annuler'),
                    )
                  : null,
              entete: afficherEtapes ? EtapesMarque(etape: _etape, noms: noms) : null,
              // En bas de l'écran, après le formulaire : ne coupe pas le passage des étapes au premier champ.
              pied: !afficherEtapes || _etape == 0 ? _lienConnexion() : null,
              enfants: enfants,
            );
        if (s.connectionState != ConnectionState.done) {
          return page([
            const Padding(
              padding: EdgeInsets.only(top: 40),
              child: Center(child: CircularProgressIndicator()),
            ),
          ]);
        }
        if (s.hasError) {
          return page([
            ErreurMarque('${s.error}'),
            BoutonMarque(
              context.tr('Réessayer', "Try again"),
              onPressed: _recharger,
            ),
          ]);
        }
        final documents = s.data!;
        // Le client accepte une version précise des conditions : tant qu'elles ne sont pas publiées,
        // pas d'inscription possible (le serveur la refuserait). On l'explique sans jargon, et on
        // permet de vérifier à nouveau sans quitter l'écran.
        if (documents.length < 2) {
          return page([
            InfoMarque(
              icone: AppIcones.horloge,
              titre: context.tr(
                'Les inscriptions ouvrent très bientôt',
                "Sign-ups will open soon",
              ),
              texte:
                  'Nous finalisons les derniers préparatifs. Revenez dans quelques instants pour créer votre compte.'
                  '${widget.onConnexion == null ? '' : '\n\nVous avez déjà un compte ? Connectez-vous dès maintenant.'}',
              action: BoutonMarque('Vérifier à nouveau', onPressed: _recharger),
            ),
          ]);
        }
        return page([
          AutofillGroup(
            child: Form(
              key: _form,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (_etape == 0)
                    ..._coordonnees()
                  else if (derniere)
                    ..._consentements(documents)
                  else
                    ..._identifiants(),
                  ErreurMarque(_erreur),
                  if (derniere)
                    BoutonMarque(
                      context.tr('Créer mon compte', 'Create my account'),
                      onPressed: () => _envoyer(documents),
                      occupe: _occupe,
                    )
                  else
                    BoutonMarque(
                      context.tr('Continuer', 'Continue'),
                      onPressed: _continuer,
                      occupe: _occupe,
                    ),
                  if (_etape == 0 && !_google) ...[
                    SeparateurMarque(context.tr('ou', 'or')),
                    BoutonGoogle(onPressed: _occupe ? null : _avecGoogle),
                  ],
                ],
              ),
            ),
          ),
        ], afficherEtapes: true);
      },
    ),
  );

  Widget? _lienConnexion() => widget.onConnexion == null
      ? null
      : Padding(
          padding: const EdgeInsets.only(top: AppSpace.s),
          child: LienMarque(
            question: context.tr(
              'Déjà un compte ?',
              'Already have an account?',
            ),
            action: context.tr('Se connecter', 'Sign in'),
            onPressed: _occupe ? null : widget.onConnexion,
          ),
        );

  List<Widget> _coordonnees() => [
    if (modeEmulateurs)
      Padding(
        padding: const EdgeInsets.only(bottom: 18),
        child: Align(
          alignment: Alignment.centerLeft,
          child: appPill(
            'MODE TEST · émulateurs ${hoteEmulateurs()}',
            color: const Color(0xFFB26A00),
          ),
        ),
      ),
    if (_google) ...[
      _Encadre(
        icone: AppIcones.identite,
        texte: 'Connecté avec Google : ${widget.emailGoogle}',
      ),
      const SizedBox(height: 20),
    ],
    ChampMarque(
      'Numéro de téléphone',
      controller: _numero,
      indication: '06 123 45 67',
      icone: AppIcones.telephone,
      prefixe: '+242',
      type: TextInputType.phone,
      autofillHints: const [AutofillHints.telephoneNumber],
      validator: (v) => normaliserMobile(v ?? '') == null
          ? 'Numéro MTN ou Airtel à 9 chiffres (06…, 05…, 04…).'
          : null,
      aide: _google
          ? 'Votre numéro mobile money.'
          : context.tr(
              'Il vous servira à vous connecter, et pour le mobile money.',
              'Use this number to sign in and for Mobile Money.',
            ),
    ),
    ChampMarque(
      context.tr('Prénom', 'First name'),
      controller: _prenom,
      icone: AppIcones.profil,
      majuscules: TextCapitalization.words,
      autofillHints: const [AutofillHints.givenName],
      validator: _obligatoire,
      longueurMax: 120,
    ),
    LibelleMarque(context.tr('Date de naissance', 'Date of birth')),
    ChampTouche(
      icone: AppIcones.anniversaire,
      texte: _naissance == null ? 'Choisir la date' : jourLisible(_naissance!),
      vide: _naissance == null,
      onTap: _choisirNaissance,
    ),
    const AideMarque(
      'Elle vous sera demandée si vous oubliez votre mot de passe.',
    ),
    const SizedBox(height: 12),
    if (_avecParrainage)
      ChampMarque(
        'Code de parrainage',
        controller: _parrainage,
        icone: AppIcones.cadeau,
        majuscules: TextCapitalization.characters,
        longueurMax: 20,
        validator: (v) =>
            (v == null ||
                v.trim().isEmpty ||
                RegExp(r'^[A-Za-z0-9]{3,20}$').hasMatch(v.trim()))
            ? null
            : 'Code invalide',
      )
    else
      Align(
        alignment: Alignment.centerLeft,
        child: TextButton.icon(
          onPressed: () => setState(() => _avecParrainage = true),
          icon: const Icon(AppIcones.cadeau, size: 20),
          label: const Text(
            'J’ai un code de parrainage',
            style: TextStyle(fontWeight: FontWeight.w600),
          ),
          style: TextButton.styleFrom(
            foregroundColor: Theme.of(context).colorScheme.primary,
            padding: EdgeInsets.zero,
          ),
        ),
      ),
  ];

  List<Widget> _identifiants() => [
    ChampMotDePasse(
      libelle: context.tr('Mot de passe', 'Password'),
      controller: _motDePasse,
      nouveau: true,
      marque: true,
      aide:
          'Au moins $motDePasseMin caractères, avec une lettre et un chiffre.',
      validator: (v) => erreurMotDePasse(v ?? ''),
    ),
    ChampMotDePasse(
      libelle: context.tr('Confirmez le mot de passe', 'Confirm your password'),
      controller: _confirmation,
      nouveau: true,
      marque: true,
      validator: (v) => v != _motDePasse.text
          ? 'Les deux mots de passe sont différents.'
          : null,
    ),
  ];

  List<Widget> _consentements(Map<String, DocumentLegal> documents) => [
    _Encadre(
      icone: AppIcones.telephone,
      texte: telephoneLisible(normaliserMobile(_numero.text) ?? _numero.text),
    ),
    vGap(AppSpace.l),
    const SizedBox(height: 8),
    for (final type in ['CGU', 'CONFIDENTIALITE'])
      Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: Material(
          color: Theme.of(context).colorScheme.surfaceContainerLow,
          borderRadius: BorderRadius.circular(16),
          clipBehavior: Clip.antiAlias,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(4, 4, 8, 0),
            child: CheckboxListTile(
              key: Key('accepter-$type'),
              contentPadding: EdgeInsets.zero,
              controlAffinity: ListTileControlAffinity.leading,
              activeColor: Theme.of(context).colorScheme.primary,
              value: _acceptes.contains(type),
              onChanged: (v) => setState(
                () => v == true ? _acceptes.add(type) : _acceptes.remove(type),
              ),
              title: Text(
                'J’accepte : ${documents[type]!.titre} (v${documents[type]!.version})',
                style: TextStyle(
                  fontSize: 14,
                  color: Theme.of(context).colorScheme.onSurface,
                ),
              ),
              subtitle: Align(
                alignment: Alignment.centerLeft,
                child: TextButton(
                  style: TextButton.styleFrom(
                    padding: EdgeInsets.zero,
                    minimumSize: const Size(0, 40),
                  ),
                  onPressed: () => _lire(documents[type]!),
                  child: Text(
                    'Lire le texte',
                    style: TextStyle(
                      color: Theme.of(context).colorScheme.primary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    const SizedBox(height: 10),
    AntiRobot(
      action: 'inscription',
      controleur: _robot,
      surJeton: (j) => setState(() => _jeton = j),
    ),
    const SizedBox(height: 16),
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
    decoration: BoxDecoration(
      color: Theme.of(context).colorScheme.secondaryContainer,
      borderRadius: BorderRadius.circular(16),
    ),
    child: Row(
      children: [
        Icon(icone, color: Theme.of(context).colorScheme.secondary),
        const SizedBox(width: 10),
        Expanded(
          child: Text(
            texte,
            style: TextStyle(
              fontWeight: FontWeight.w600,
              color: Theme.of(context).colorScheme.onSurface,
            ),
          ),
        ),
      ],
    ),
  );
}
