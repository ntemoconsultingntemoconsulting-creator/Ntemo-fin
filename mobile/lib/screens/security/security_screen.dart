import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/mouvement.dart';
import '../../core/widgets/champ_mot_de_passe.dart';
import '../../models/securite.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import '../../services/securite_locale.dart';
import '../../services/session.dart';
import '../../services/verrou.dart';
import 'clavier_pin.dart';
import '../../core/app_icones.dart';

/// Sécurité du compte [SEC-02, SEC-06] : empreinte, code PIN, appareils connectés et dernières connexions.
class SecurityScreen extends StatefulWidget {
  const SecurityScreen({super.key});
  @override
  State<SecurityScreen> createState() => _SecurityScreenState();
}

class _SecurityScreenState extends State<SecurityScreen> {
  SecuriteCompte? _securite;
  String? _appareilId;
  String? _erreur;
  String? _succes;
  var _occupe = false;

  @override
  void initState() {
    super.initState();
    _charger();
  }

  Future<void> _charger() async {
    try {
      final id = _appareilId ??= await SecuriteLocale.instance.appareilId();
      final s = await ClientService.instance.securite(id);
      if (mounted) setState(() => _securite = s);
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    }
  }

  Future<void> _agir(Future<void> Function() action, String succes) async {
    setState(() {
      _occupe = true;
      _erreur = null;
      _succes = null;
    });
    try {
      await action();
      if (mounted) setState(() => _succes = succes);
      await _charger();
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  Future<void> _basculerBiometrie(Verrou v, bool activer) async {
    if (!activer) return _agir(v.desactiverBiometrie, 'Empreinte désactivée sur cet appareil.');
    final preuve = await demanderPin(context, titre: 'Activer l’empreinte', detail: 'Saisissez votre code PIN pour confirmer.');
    if (preuve == null) return;
    await _agir(() => v.activerBiometrie(preuve.pin), 'Empreinte activée : elle ouvrira l’application sur cet appareil.');
  }

  Future<void> _deconnecter(AppareilClient a) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Déconnecter cet appareil ?'),
        content: Text('« ${a.nom} » devra se reconnecter (mot de passe ou Google) pour accéder à votre compte.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Annuler')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Déconnecter')),
        ],
      ),
    );
    if (ok != true) return;
    await _agir(() => ClientService.instance.deconnecterAppareil(appareilId: _appareilId!, cible: a.id), '« ${a.nom} » est déconnecté.');
  }

  String _quand(DateTime? d) {
    if (d == null) return '';
    final h = '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
    return '${jourLisible(d)} à $h';
  }

  @override
  Widget build(BuildContext context) {
    final v = VerrouPortee.maybeOf(context);
    final s = _securite;
    if (s == null) {
      return AppScrollPage(title: context.tr('Sécurité du compte', "Account security"), children: [
        if (_erreur == null) const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator())) else appErreur(_erreur),
      ]);
    }
    final biometrie = v?.biometriePrete ?? s.etat.biometrie;
    final google = SessionClient.of(context).fiche.google;
    return AppScrollPage(
      title: context.tr('Sécurité du compte', "Account security"),
      onRefresh: _charger,
      children: [
        Apparition(
          child: CarteDegrade(
            couleurs: degradeDe(AppColors.green),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              TuileIcone(icone: AppIcones.securite, couleur: Colors.white, fond: Colors.white.withValues(alpha: .18), taille: 46),
              const SizedBox(width: AppSpace.m),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  const Text('Compte protégé', style: TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.w800)),
                  vGap(AppSpace.xs),
                  Text(
                    'Code PIN à ${s.etat.pinLongueur ?? 4} chiffres${biometrie ? ' et empreinte' : ''}. '
                    'Demandé à l’ouverture, après 5 minutes d’inactivité et avant chaque retrait ou paiement.',
                    style: const TextStyle(color: Colors.white, fontSize: 13, height: 1.4),
                  ),
                ]),
              ),
            ]),
          ),
        ),
        vGap(AppSpace.l),
        if (_succes != null) Padding(padding: const EdgeInsets.only(bottom: AppSpace.m), child: BandeauSucces(texte: _succes!)),
        appErreur(_erreur),
        sectionTitle('Méthodes de sécurité'),
        GroupeMenu(lignes: [
          MergeSemantics(
            child: LigneMenu(
              icone: AppIcones.empreinte,
              titre: context.tr('Empreinte ou visage', "Fingerprint or face"),
              detail: v?.biometrieMaterielle == true ? 'Pour ouvrir l’application sur cet appareil' : 'Non disponible sur cet appareil',
              droite: Switch(
                value: biometrie,
                onChanged: _occupe || v == null || !v.biometrieMaterielle ? null : (x) => _basculerBiometrie(v, x),
                activeThumbColor: Colors.white,
                activeTrackColor: AppColors.green,
              ),
            ),
          ),
          LigneMenu(
            icone: AppIcones.pin,
            titre: context.tr('Changer mon code PIN', "Change my PIN"),
            detail: context.tr('Ancien code, puis le nouveau', "Enter your current PIN, then the new one"),
            onTap: _occupe || v == null
                ? null
                : () async {
                    final ok = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => const ChangerPinScreen()));
                    if (ok == true && mounted) {
                      setState(() => _succes = 'Code PIN modifié.');
                      _charger();
                    }
                  },
          ),
          if (google)
            LigneMenu(
              icone: AppIcones.compte,
              titre: context.tr('Connexion avec Google', "Google sign-in"),
              detail: context.tr('Votre mot de passe est celui de votre compte Google.', "You use your Google account password."),
            )
          else
            LigneMenu(
              icone: AppIcones.cle,
              titre: context.tr('Changer mon mot de passe', "Change my password"),
              detail: context.tr('Pour vous connecter avec votre numéro', "For signing in with your phone number"),
              onTap: _occupe
                  ? null
                  : () async {
                      final ok = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => const ChangerMotDePasseScreen()));
                      if (ok == true && mounted) setState(() => _succes = 'Mot de passe modifié.');
                    },
            ),
        ]),
        sectionTitle('Appareils connectés'),
        GroupeMenu(lignes: [
          for (final a in s.appareils)
            LigneMenu(
              icone: a.plateforme == 'web' ? AppIcones.ordinateur : AppIcones.telephone,
              couleur: a.deconnecte ? Theme.of(context).colorScheme.onSurfaceVariant : AppColors.blue,
              titre: a.actuel ? '${a.nom} (cet appareil)' : a.nom,
              detail: a.deconnecte ? 'Déconnecté' : 'Dernière utilisation : ${_quand(a.dernierLe)}',
              droite: a.actuel || a.deconnecte
                  ? null
                  : TextButton(
                      style: TextButton.styleFrom(foregroundColor: AppColors.rouge),
                      onPressed: _occupe ? null : () => _deconnecter(a),
                      child: const Text('Déconnecter'),
                    ),
            ),
        ]),
        sectionTitle('Dernières connexions'),
        s.connexions.isEmpty
            ? appCard(const EmptyState(icon: AppIcones.identite, title: 'Aucune activité', message: 'Les ouvertures et les alertes de sécurité apparaîtront ici.'))
            : GroupeMenu(lignes: [
                for (final c in s.connexions)
                  LigneMenu(
                    icone: c.alerte ? AppIcones.attention : AppIcones.succes,
                    couleur: c.alerte ? AppColors.rouge : AppColors.green,
                    titre: c.libelle,
                    detail: '${_quand(c.date)}${c.appareil == null ? '' : ' · ${c.appareil}'}',
                  ),
              ]),
        vGap(AppSpace.l),
        const NoteInfo(
          icone: AppIcones.info,
          texte: 'Après 5 codes PIN erronés, le compte est bloqué : il faut alors se reconnecter et confirmer son identité. '
              'Un appareil que vous ne reconnaissez pas ? Déconnectez-le puis changez votre code PIN.',
        ),
      ],
    );
  }
}

/// Changement du code PIN : ancien code, puis nouveau code confirmé.
class ChangerPinScreen extends StatefulWidget {
  const ChangerPinScreen({super.key});
  @override
  State<ChangerPinScreen> createState() => _ChangerPinScreenState();
}

class _ChangerPinScreenState extends State<ChangerPinScreen> {
  String? _ancien;
  String? _erreur;

  @override
  Widget build(BuildContext context) {
    final v = VerrouPortee.of(context);
    final nav = Navigator.of(context);
    return AppPage(
      title: context.tr('Changer mon code PIN', "Change my PIN"),
      child: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 380),
            child: _ancien == null
                ? Column(mainAxisSize: MainAxisSize.min, children: [
                    const TuileIcone(icone: AppIcones.cadenas, taille: 60),
                    const SizedBox(height: AppSpace.l),
                    Text('Saisissez votre code actuel', style: TextStyle(color: Theme.of(context).colorScheme.onSurface, fontSize: 20, fontWeight: FontWeight.w800)),
                    const SizedBox(height: AppSpace.xl),
                    ClavierPin(
                      longueur: v.longueurPin,
                      erreur: _erreur,
                      surValider: (pin) async {
                        setState(() {
                          _ancien = pin;
                          _erreur = null;
                        });
                        return null;
                      },
                    ),
                  ])
                : ChoixPin(
                    titre: context.tr('Choisissez votre nouveau code', "Choose a new PIN"),
                    surChoisi: (pin) async {
                      if (pin == _ancien) return 'Le nouveau code doit être différent de l’ancien.';
                      try {
                        await v.changerPin(ancien: _ancien!, nouveau: pin);
                        nav.pop(true);
                        return null;
                      } on ErreurApp catch (e) {
                        // Ancien code erroné : on le redemande.
                        if (e.raison == 'PIN_ERRONE' || e.raison == 'PIN_BLOQUE') {
                          setState(() {
                            _ancien = null;
                            _erreur = e.message;
                          });
                          if (e.raison == 'PIN_BLOQUE') nav.pop();
                          return null;
                        }
                        return e.message;
                      }
                    },
                  ),
          ),
        ),
      ),
    );
  }
}

/// Changement du mot de passe de connexion, avec l'actuel.
class ChangerMotDePasseScreen extends StatefulWidget {
  const ChangerMotDePasseScreen({super.key});
  @override
  State<ChangerMotDePasseScreen> createState() => _ChangerMotDePasseScreenState();
}

class _ChangerMotDePasseScreenState extends State<ChangerMotDePasseScreen> {
  final _form = GlobalKey<FormState>();
  final _ancien = TextEditingController();
  final _nouveau = TextEditingController();
  final _confirmation = TextEditingController();
  bool _occupe = false;
  String? _erreur;

  @override
  void dispose() {
    for (final c in [_ancien, _nouveau, _confirmation]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _envoyer() async {
    setState(() => _erreur = null);
    if (!_form.currentState!.validate()) return;
    setState(() => _occupe = true);
    try {
      await ClientService.instance.changerMotDePasse(ancien: _ancien.text, nouveau: _nouveau.text);
      if (mounted) Navigator.of(context).pop(true);
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) => AppPage(
        title: context.tr('Changer mon mot de passe', "Change my password"),
        child: SafeArea(
          child: Form(
            key: _form,
            child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 24), children: [
              ChampMotDePasse(libelle: 'Mot de passe actuel', controller: _ancien, validator: (v) => (v ?? '').isEmpty ? 'Champ obligatoire' : null),
              ChampMotDePasse(
                libelle: context.tr('Nouveau mot de passe', "New password"),
                controller: _nouveau,
                nouveau: true,
                aide: 'Au moins $motDePasseMin caractères, avec une lettre et un chiffre.',
                validator: (v) => erreurMotDePasse(v ?? ''),
              ),
              ChampMotDePasse(
                libelle: context.tr('Confirmez le mot de passe', "Confirm your password"),
                controller: _confirmation,
                nouveau: true,
                validator: (v) => v != _nouveau.text ? 'Les deux mots de passe sont différents.' : null,
              ),
              appErreur(_erreur),
              appButton(_occupe ? 'Enregistrement…' : context.tr('Enregistrer', "Save"), onPressed: _occupe ? null : _envoyer),
            ]),
          ),
        ),
      );
}
