import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/champ_mot_de_passe.dart';
import '../../models/securite.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import '../../services/securite_locale.dart';
import '../../services/session.dart';
import '../../services/verrou.dart';
import 'clavier_pin.dart';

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
      return AppScrollPage(title: 'Sécurité du compte', children: [
        if (_erreur == null) const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator())) else appErreur(_erreur),
      ]);
    }
    final biometrie = v?.biometriePrete ?? s.etat.biometrie;
    return AppScrollPage(
      title: 'Sécurité du compte',
      onRefresh: _charger,
      children: [
        CarteDegrade(
          couleurs: const [Color(0xFF0B5E1F), AppColors.green, Color(0xFF2E9E3A)],
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(color: Colors.white.withValues(alpha: .18), borderRadius: BorderRadius.circular(14)),
              child: const Icon(Icons.verified_user_outlined, color: Colors.white, size: 24),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Text('Compte protégé', style: TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.w800)),
                vGap(4),
                Text(
                  'Code PIN à ${s.etat.pinLongueur ?? 4} chiffres${biometrie ? ' et empreinte' : ''}. '
                  'Demandé à l’ouverture, après 5 minutes d’inactivité et avant chaque retrait ou paiement.',
                  style: const TextStyle(color: Colors.white, fontSize: 13, height: 1.35),
                ),
              ]),
            ),
          ]),
        ),
        vGap(),
        if (_succes != null)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Semantics(
              liveRegion: true,
              child: appCard(
                Row(children: [
                  const Icon(Icons.check_circle_outline, color: AppColors.green, size: 20),
                  const SizedBox(width: 10),
                  Expanded(child: Text(_succes!, style: const TextStyle(color: AppColors.green, fontWeight: FontWeight.w700, fontSize: 13))),
                ]),
                color: AppColors.vertClair,
              ),
            ),
          ),
        appErreur(_erreur),
        sectionTitle('Méthodes de sécurité'),
        appCard(Column(children: [
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            secondary: const Icon(Icons.fingerprint, color: AppColors.navy),
            value: biometrie,
            onChanged: _occupe || v == null || !v.biometrieMaterielle ? null : (x) => _basculerBiometrie(v, x),
            activeThumbColor: AppColors.green,
            title: const Text('Empreinte ou visage', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
            subtitle: Text(
              v?.biometrieMaterielle == true ? 'Pour ouvrir l’application sur cet appareil' : 'Non disponible sur cet appareil',
              style: const TextStyle(fontSize: 11),
            ),
          ),
          const Divider(color: AppColors.line),
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.password, color: AppColors.navy),
            title: const Text('Changer mon code PIN', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
            subtitle: const Text('Ancien code, puis le nouveau', style: TextStyle(fontSize: 11)),
            trailing: const Icon(Icons.chevron_right),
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
          const Divider(color: AppColors.line),
          if (SessionClient.of(context).fiche.google)
            const ListTile(
              contentPadding: EdgeInsets.zero,
              leading: Icon(Icons.account_circle_outlined, color: AppColors.navy),
              title: Text('Connexion avec Google', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
              subtitle: Text('Votre mot de passe est celui de votre compte Google.', style: TextStyle(fontSize: 11)),
            )
          else
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.key_outlined, color: AppColors.navy),
              title: const Text('Changer mon mot de passe', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
              subtitle: const Text('Pour vous connecter avec votre numéro', style: TextStyle(fontSize: 11)),
              trailing: const Icon(Icons.chevron_right),
              onTap: _occupe
                  ? null
                  : () async {
                      final ok = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => const ChangerMotDePasseScreen()));
                      if (ok == true && mounted) setState(() => _succes = 'Mot de passe modifié.');
                    },
            ),
        ])),
        sectionTitle('Appareils connectés'),
        appCard(Column(children: [
          for (final (i, a) in s.appareils.indexed) ...[
            if (i > 0) const Divider(color: AppColors.line),
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: Icon(a.plateforme == 'web' ? Icons.laptop_outlined : Icons.smartphone_outlined, color: AppColors.navy),
              title: Text(a.actuel ? '${a.nom} (cet appareil)' : a.nom, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
              subtitle: Text(a.deconnecte ? 'Déconnecté' : 'Dernière utilisation : ${_quand(a.dernierLe)}', style: const TextStyle(fontSize: 11)),
              trailing: a.actuel || a.deconnecte
                  ? null
                  : TextButton(onPressed: _occupe ? null : () => _deconnecter(a), child: const Text('Déconnecter')),
            ),
          ],
        ])),
        sectionTitle('Dernières connexions'),
        appCard(s.connexions.isEmpty
            ? const EmptyState(icon: Icons.verified_user_outlined, title: 'Aucune activité', message: 'Les ouvertures et les alertes de sécurité apparaîtront ici.')
            : Column(children: [
                for (final (i, c) in s.connexions.indexed) ...[
                  if (i > 0) const Divider(color: AppColors.line, height: 12),
                  Row(children: [
                    Icon(c.alerte ? Icons.warning_amber_rounded : Icons.check_circle_outline, size: 18, color: c.alerte ? const Color(0xFFB3261E) : AppColors.green),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(c.libelle, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.ink)),
                        Text('${_quand(c.date)}${c.appareil == null ? '' : ' · ${c.appareil}'}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                      ]),
                    ),
                  ]),
                ],
              ])),
        vGap(),
        const Text(
          'Après 5 codes PIN erronés, le compte est bloqué : il faut alors se reconnecter et confirmer son identité. '
          'Un appareil que vous ne reconnaissez pas ? Déconnectez-le puis changez votre code PIN.',
          style: TextStyle(color: AppColors.muted, fontSize: 11),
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
      title: 'Changer mon code PIN',
      child: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 380),
            child: _ancien == null
                ? Column(mainAxisSize: MainAxisSize.min, children: [
                    const Text('Saisissez votre code actuel', style: TextStyle(color: AppColors.navy, fontSize: 18, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 16),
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
                    titre: 'Choisissez votre nouveau code',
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
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Changer mon mot de passe', style: TextStyle(fontWeight: FontWeight.w700, color: AppColors.navy))),
        body: SafeArea(
          child: Form(
            key: _form,
            child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 24), children: [
              ChampMotDePasse(libelle: 'Mot de passe actuel', controller: _ancien, validator: (v) => (v ?? '').isEmpty ? 'Champ obligatoire' : null),
              ChampMotDePasse(
                libelle: 'Nouveau mot de passe',
                controller: _nouveau,
                nouveau: true,
                aide: 'Au moins $motDePasseMin caractères, avec une lettre et un chiffre.',
                validator: (v) => erreurMotDePasse(v ?? ''),
              ),
              ChampMotDePasse(
                libelle: 'Confirmez le mot de passe',
                controller: _confirmation,
                nouveau: true,
                validator: (v) => v != _nouveau.text ? 'Les deux mots de passe sont différents.' : null,
              ),
              appErreur(_erreur),
              appButton(_occupe ? 'Enregistrement…' : 'Enregistrer', onPressed: _occupe ? null : _envoyer),
            ]),
          ),
        ),
      );
}
