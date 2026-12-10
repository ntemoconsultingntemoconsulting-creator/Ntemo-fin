import 'package:flutter/material.dart';
import '../../core/app_theme.dart';
import '../../core/format.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/pin_dialog.dart';
import '../../data/models.dart';
import '../../data/repository.dart';
import '../../data/session.dart';

class SecurityScreen extends StatefulWidget {
  const SecurityScreen({super.key});

  @override
  State<SecurityScreen> createState() => _SecurityScreenState();
}

class _SecurityScreenState extends State<SecurityScreen> {
  late final Stream<List<Device>> _devices = Repo.instance.watchDevices();
  late final Stream<List<LoginEntry>> _logins = Repo.instance.watchLogins();

  void _snack(String text, {Color? color}) => showSnack(context, text, color: color);

  Future<void> _set(String key, bool value) async {
    try {
      await Repo.instance.setSecurity(key, value);
    } catch (e) {
      if (mounted) _snack(errorMessage(e), color: AppColors.red);
    }
  }

  Future<void> _changePin(AppUser user) async {
    if (user.hasPin) {
      final ok = await verifyPin(context, user);
      if (!ok || !mounted) return;
    }
    final changed = await createPin(context, title: 'Nouveau code PIN');
    if (changed && mounted) _snack('Code PIN modifié.', color: AppColors.green);
  }

  Future<void> _trust(Device d) async {
    try {
      await Repo.instance.trustDevice(d.id);
      if (mounted) _snack('Appareil ajouté à vos appareils de confiance.', color: AppColors.green);
    } catch (e) {
      if (mounted) _snack(errorMessage(e), color: AppColors.red);
    }
  }

  Future<void> _blockDevice(Device d) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Bloquer cet appareil ?'),
        content: Text(
          '${d.name} sera déconnecté et ne pourra plus accéder à votre compte. '
          'Pensez à changer votre code PIN.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Annuler')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.red),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Bloquer'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      await Repo.instance.blockDevice(d.id);
      if (mounted) _snack('Appareil bloqué.', color: AppColors.red);
    } catch (e) {
      if (mounted) _snack(errorMessage(e), color: AppColors.red);
    }
  }

  void _showList<T>(String title, List<T> items, Widget Function(T) row, String empty) {
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      backgroundColor: Colors.white,
      builder: (_) => SafeArea(
        child: ListView(shrinkWrap: true, padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
          children: [
          Text(title, style: const TextStyle(
            fontSize: 20, fontWeight: FontWeight.w800, color: AppColors.navy,
          )),
          const SizedBox(height: 8),
          if (items.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 16),
              child: Text(empty, style: const TextStyle(color: AppColors.muted)),
            ),
          for (final i in items) row(i),
        ]),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final user = Session.userOf(context);
    return Scaffold(
        backgroundColor: AppColors.background,
        body: SafeArea(
          child: Column(children: [
            const ScreenHeader(title: 'Sécurité du compte'),
            Expanded(
              child: StreamBuilder<List<Device>>(
                stream: _devices,
                builder: (context, devSnap) => StreamBuilder<List<LoginEntry>>(
                  stream: _logins,
                  builder: (context, logSnap) {
                    final devices = devSnap.data ?? const <Device>[];
                    final logins = logSnap.data ?? const <LoginEntry>[];
                    final untrusted = devices.where((d) => !d.trusted).toList();
                    return ListView(
                padding: const EdgeInsets.fromLTRB(20, 22, 20, 28),
                children: [
                  _statusBanner(user),
                  const SizedBox(height: 18),
                  _settingsCard(user, devices, logins),
                  for (final d in untrusted) ...[
                    const SizedBox(height: 18),
                    _newDeviceCard(d),
                  ],
                  const SizedBox(height: 18),
                  Text(
                    'Après ${Repo.maxPinFailures} codes PIN erronés, les validations sont '
                    'bloquées pendant ${Repo.pinLockDuration.inMinutes} minutes.',
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 14, color: AppColors.muted, height: 1.5),
                  ),
                ],
              );
                  },
                ),
              ),
            ),
          ]),
        ),
      );
  }

  // ---------- Bandeau d'état ----------
  Widget _statusBanner(AppUser user) {
    final ok = user.biometrics && user.smsCode && user.hasPin;
    final color = ok ? AppColors.green : const Color(0xFFB8650E);
    return Container(
      padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
      decoration: BoxDecoration(
        color: ok ? AppColors.greenSoft : AppColors.orangeSoft,
        borderRadius: BorderRadius.circular(22),
      ),
      child: Row(children: [
        Icon(ok ? Icons.verified_user_outlined : Icons.gpp_maybe_outlined,
          color: color, size: 40),
        const SizedBox(width: 20),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(ok ? 'Compte bien protégé' : 'Protection à renforcer',
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: color)),
            const SizedBox(height: 2),
            Text(
              ok
                  ? 'PIN, biométrie et appareil de confiance actifs'
                  : !user.hasPin
                      ? 'Créez votre code PIN'
                      : 'Activez la biométrie et le code SMS',
              style: TextStyle(fontSize: 14, color: color),
            ),
          ]),
        ),
      ]),
    );
  }

  // ---------- Réglages ----------
  Widget _settingsCard(AppUser user, List<Device> devices, List<LoginEntry> logins) => Container(
        padding: const EdgeInsets.fromLTRB(24, 6, 24, 6),
        decoration: BoxDecoration(
          color: Colors.white, borderRadius: BorderRadius.circular(22),
        ),
        child: Column(children: [
          _toggleRow('Empreinte ou reconnaissance faciale',
            'Pour ouvrir l’application et valider',
            user.biometrics, (v) => _set('biometrics', v)),
          _toggleRow('Code SMS pour les changements sensibles',
            'Téléphone, PIN, bénéficiaires',
            user.smsCode, (v) => _set('smsCode', v)),
          _toggleRow('Masquer les soldes à l’ouverture',
            'Affichage sur demande',
            user.hideBalances, (v) => _set('hideBalances', v)),
          _linkRow(user.hasPin ? 'Changer mon code PIN' : 'Créer mon code PIN',
            user.pinUpdatedAt == null
                ? 'Aucun code PIN défini'
                : 'Dernière modification : ${dateShort(user.pinUpdatedAt!)}',
            () => _changePin(user)),
          _linkRow('Appareils connectés',
            devices.length <= 1
                ? 'Cet appareil uniquement'
                : 'Cet appareil · ${devices.length - 1} autre${devices.length > 2 ? 's' : ''}',
            () => _showList<Device>('Appareils connectés', devices, (d) => ListTile(
              contentPadding: EdgeInsets.zero,
              leading: Icon(d.trusted ? Icons.verified_user_outlined : Icons.gpp_maybe_outlined,
                color: d.trusted ? AppColors.green : AppColors.red),
              title: Text(d.name),
              subtitle: Text(d.lastSeen == null ? '—' : 'Vu ${relativeDateTime(d.lastSeen!)}'),
              trailing: IconButton(
                tooltip: 'Bloquer',
                icon: const Icon(Icons.block_rounded, color: AppColors.red),
                onPressed: () {
                  Navigator.pop(context);
                  _blockDevice(d);
                },
              ),
            ), 'Aucun appareil.')),
          _linkRow('Historique des connexions',
            user.lastLoginAt == null
                ? 'Aucune connexion enregistrée'
                : 'Dernière connexion : ${relativeDateTime(user.lastLoginAt!)}',
            () => _showList<LoginEntry>('Historique des connexions', logins, (l) => ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.login_rounded, color: AppColors.navy),
              title: Text(l.platform),
              subtitle: Text(relativeDateTime(l.at)),
            ), 'Aucune connexion enregistrée.'),
            last: true),
        ]),
      );

  Widget _rowShell({required Widget child, bool last = false, VoidCallback? onTap}) =>
      InkWell(
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 18),
          decoration: BoxDecoration(
            border: last ? null : const Border(bottom: BorderSide(color: AppColors.line)),
          ),
          child: child,
        ),
      );

  Widget _texts(String title, String subtitle) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(title, style: const TextStyle(
            fontSize: 17, fontWeight: FontWeight.w700, color: AppColors.navy, height: 1.5,
          )),
          const SizedBox(height: 2),
          Text(subtitle, style: const TextStyle(fontSize: 15, color: AppColors.muted)),
        ],
      );

  Widget _toggleRow(String title, String subtitle, bool value, ValueChanged<bool> onChanged) =>
      _rowShell(
        onTap: () => onChanged(!value),
        child: Row(children: [
          Expanded(child: _texts(title, subtitle)),
          const SizedBox(width: 16),
          Switch(
            value: value,
            onChanged: onChanged,
            activeThumbColor: Colors.white,
            activeTrackColor: AppColors.green,
            inactiveThumbColor: Colors.white,
            inactiveTrackColor: const Color(0xFFB8C2D3),
            trackOutlineColor: const WidgetStatePropertyAll(Colors.transparent),
          ),
        ]),
      );

  Widget _linkRow(String title, String subtitle, VoidCallback onTap, {bool last = false}) =>
      _rowShell(
        last: last,
        onTap: onTap,
        child: Row(children: [
          Expanded(child: _texts(title, subtitle)),
          const Icon(Icons.chevron_right_rounded, color: AppColors.navy, size: 28),
        ]),
      );

  // ---------- Alerte nouvel appareil ----------
  Widget _newDeviceCard(Device d) => Container(
        padding: const EdgeInsets.fromLTRB(24, 22, 24, 18),
        decoration: BoxDecoration(
          color: Colors.white, borderRadius: BorderRadius.circular(22),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Nouvel appareil détecté', style: TextStyle(
            fontSize: 17, fontWeight: FontWeight.w700, color: AppColors.red,
          )),
          const SizedBox(height: 4),
          Text([
            d.name,
            if (d.location.isNotEmpty) d.location,
            if (d.lastSeen != null) relativeDateTime(d.lastSeen!),
          ].join(' · '),
            style: const TextStyle(fontSize: 15, color: AppColors.muted)),
          const SizedBox(height: 16),
          Row(children: [
            Expanded(
              child: SizedBox(
                height: 62,
                child: OutlinedButton(
                  onPressed: () => _trust(d),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: AppColors.navy,
                    side: const BorderSide(color: AppColors.navy, width: 1.5),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                  ),
                  child: const Text('C’est moi', style: TextStyle(
                    fontSize: 18, fontWeight: FontWeight.w700,
                  )),
                ),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: SizedBox(
                height: 62,
                child: FilledButton(
                  onPressed: () => _blockDevice(d),
                  style: FilledButton.styleFrom(
                    backgroundColor: AppColors.red,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                  ),
                  child: const Text('Bloquer', style: TextStyle(
                    fontSize: 18, fontWeight: FontWeight.w700,
                  )),
                ),
              ),
            ),
          ]),
        ]),
      );
}
