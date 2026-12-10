import 'package:flutter/material.dart';
import '../../core/app_theme.dart';
import '../../core/format.dart';
import '../../core/widgets/app_widgets.dart';
import '../../data/models.dart';
import '../../data/repository.dart';
import '../../data/session.dart';
import '../savings/save_screen.dart';
import '../vaults/vaults_screen.dart';
import '../tontines/tontine_screen.dart';
import '../contributions/contributions_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  /// null = suit la préférence « Masquer les soldes à l'ouverture ».
  bool? _showBalance;
  late final Stream<List<Vault>> _vaultsStream;
  late final Stream<List<Tontine>> _tontinesStream;

  @override
  void initState() {
    super.initState();
    _vaultsStream = Repo.instance.watchVaults();
    _tontinesStream = Repo.instance.watchTontines();
  }

  void _open(Widget page) =>
      Navigator.push(context, MaterialPageRoute(builder: (_) => page));

  bool get _visible => _showBalance ?? !Session.userOf(context).hideBalances;

  String _amount(int value) => _visible ? fcfa(value) : '••••••';

  @override
  Widget build(BuildContext context) {
    final user = Session.userOf(context);
    return Scaffold(
        backgroundColor: AppColors.background,
        body: SafeArea(
          child: StreamBuilder<List<Vault>>(
            stream: _vaultsStream,
            builder: (context, vaultSnap) => StreamBuilder<List<Tontine>>(
              stream: _tontinesStream,
              builder: (context, tontineSnap) => _content(
                user,
                vaultSnap.data,
                tontineSnap.data,
                vaultSnap.error ?? tontineSnap.error,
              ),
            ),
          ),
        ),
      );
  }

  Widget _content(AppUser user, List<Vault>? vaults, List<Tontine>? tontines, Object? error) {
    final inVaults = (vaults ?? const <Vault>[]).fold<int>(0, (s, v) => s + v.saved);
    final next = _nextTontine(user, tontines ?? const []);
    return ListView(
            padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
            children: [
              _header(),
              const SizedBox(height: 22),
              Text('Bonjour ${user.firstName.isEmpty ? '' : user.firstName},', style: const TextStyle(
                fontSize: 21, fontWeight: FontWeight.w800, color: AppColors.navy,
              )),
              const SizedBox(height: 4),
              const Text('Votre épargne, vos projets, notre priorité.',
                style: TextStyle(fontSize: 15, color: AppColors.muted)),
              const SizedBox(height: 20),
              if (error != null) ...[
                ErrorView(error: error),
                const SizedBox(height: 12),
              ],
              _balanceCard(user.balance, inVaults, vaults == null),
              const SizedBox(height: 26),
              _sectionTitle('Accès rapides'),
              const SizedBox(height: 14),
              Row(children: [
                _quick(Icons.download_rounded, 'Épargner', AppColors.green, const SaveScreen()),
                _quick(Icons.camera_outlined, 'Coffre', AppColors.blue, const VaultsScreen()),
                _quick(Icons.people_outline_rounded, 'Tontine', AppColors.blue, const TontineScreen()),
                _quick(Icons.favorite_border_rounded, 'Cotiser', AppColors.green, const ContributionsScreen()),
              ]),
              const SizedBox(height: 26),
              Row(children: [
                Expanded(child: _sectionTitle('Mes coffres')),
                GestureDetector(
                  onTap: () => _open(const VaultsScreen()),
                  child: const Text('Voir tout', style: TextStyle(
                    fontSize: 15, fontWeight: FontWeight.w700, color: AppColors.navy,
                  )),
                ),
              ]),
              const SizedBox(height: 14),
              if (vaults == null)
                const LoadingView()
              else if (vaults.isEmpty)
                _emptyVaultCard()
              else
                _vaultCard(vaults.first),
              if (next != null) ...[
                const SizedBox(height: 18),
                _nextContributionCard(next),
              ],
            ],
          );
  }

  /// Prochaine tontine dont l'utilisateur n'a pas encore payé le tour en cours.
  Tontine? _nextTontine(AppUser user, List<Tontine> tontines) {
    for (final t in tontines) {
      if (!t.hasPaid(user.uid) && t.nextDate != null) return t;
    }
    return null;
  }

  // ---------- En-tête : logo + nom + cloche ----------
  Widget _header() => Row(children: [
        Container(
          width: 54,
          height: 54,
          decoration: BoxDecoration(
            color: Colors.white,
            shape: BoxShape.circle,
            border: Border.all(color: AppColors.green, width: 1.5),
          ),
          child: ClipOval(
            child: Transform.scale(
              scale: 1.7, // le logo source a beaucoup de marge blanche
              child: Image.asset('assets/images/logo.jpeg', fit: BoxFit.cover),
            ),
          ),
        ),
        const SizedBox(width: 14),
        const Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text.rich(TextSpan(children: [
              TextSpan(text: 'NTEMO ', style: TextStyle(color: AppColors.navy)),
              TextSpan(text: 'Fin', style: TextStyle(color: AppColors.green)),
            ]), style: TextStyle(fontSize: 24, fontWeight: FontWeight.w800, height: 1.1)),
            SizedBox(height: 4),
            Text('ÉPARGNEZ · PROTÉGEZ · RÉALISEZ', style: TextStyle(
              fontSize: 11, letterSpacing: 1.2, fontWeight: FontWeight.w600,
              color: AppColors.muted,
            )),
          ]),
        ),
        Container(
          width: 56,
          height: 56,
          decoration: BoxDecoration(
            color: Colors.white,
            shape: BoxShape.circle,
            border: Border.all(color: AppColors.line),
          ),
          child: IconButton(
            onPressed: () => showSnack(context, 'Aucune nouvelle notification.'),
            icon: const Icon(Icons.notifications_none_rounded, color: AppColors.navy, size: 28),
          ),
        ),
      ]);

  // ---------- Carte du solde (dégradé vert → turquoise) ----------
  Widget _balanceCard(int available, int inVaults, bool loading) => Container(
        padding: const EdgeInsets.fromLTRB(28, 28, 28, 20),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(24),
          gradient: const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [AppColors.green, AppColors.teal],
          ),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            const Expanded(
              child: Text('Solde total épargné', style: TextStyle(
                color: Colors.white, fontSize: 15, fontWeight: FontWeight.w600,
              )),
            ),
            GestureDetector(
              onTap: () => setState(() => _showBalance = !_visible),
              child: Icon(
                _visible ? Icons.visibility_outlined : Icons.visibility_off_outlined,
                color: Colors.white, size: 28,
              ),
            ),
          ]),
          const SizedBox(height: 8),
          Row(crossAxisAlignment: CrossAxisAlignment.baseline,
            textBaseline: TextBaseline.alphabetic, children: [
            Flexible(
              child: FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: Text(loading ? '…' : _amount(available + inVaults), style: const TextStyle(
                  color: Colors.white, fontSize: 44, fontWeight: FontWeight.w800,
                )),
              ),
            ),
            const SizedBox(width: 10),
            const Text('FCFA', style: TextStyle(
              color: Colors.white, fontSize: 20, fontWeight: FontWeight.w700,
            )),
          ]),
          const SizedBox(height: 14),
          Row(children: [
            _subBalance('Disponible', _amount(available)),
            const SizedBox(width: 28),
            _subBalance('Dans les coffres', loading ? '…' : _amount(inVaults)),
          ]),
          const SizedBox(height: 18),
          Divider(color: Colors.white.withValues(alpha: .3), height: 1),
          const SizedBox(height: 16),
          Row(children: [
            const Icon(Icons.shield_outlined, color: Colors.white, size: 18),
            const SizedBox(width: 10),
            Expanded(
              child: Text('Fonds détenus par ${Session.configOf(context).emfName}, agréé COBAC',
                style: const TextStyle(color: Colors.white, fontSize: 13)),
            ),
          ]),
        ]),
      );

  Widget _subBalance(String label, String value) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: TextStyle(
            color: Colors.white.withValues(alpha: .9), fontSize: 14,
          )),
          const SizedBox(height: 2),
          Text(value, style: const TextStyle(
            color: Colors.white, fontSize: 17, fontWeight: FontWeight.w800,
          )),
        ],
      );

  Widget _sectionTitle(String text) => Text(text, style: const TextStyle(
        fontSize: 19, fontWeight: FontWeight.w700, color: AppColors.navy,
      ));

  // ---------- Accès rapides ----------
  Widget _quick(IconData icon, String label, Color color, Widget page) => Expanded(
        child: GestureDetector(
          onTap: () => _open(page),
          child: Column(children: [
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 10),
              child: AspectRatio(
                aspectRatio: 1,
                child: Container(
                  decoration: BoxDecoration(
                    color: color, borderRadius: BorderRadius.circular(22),
                  ),
                  child: Icon(icon, color: Colors.white, size: 32),
                ),
              ),
            ),
            const SizedBox(height: 10),
            Text(label, style: const TextStyle(
              fontSize: 15, fontWeight: FontWeight.w600, color: AppColors.navy,
            )),
          ]),
        ),
      );

  // ---------- Carte coffre ----------
  Widget _vaultCard(Vault v) {
    final style = vaultPalette[v.colorIndex % vaultPalette.length];
    final unlock = v.locked && v.unlockDate != null
        ? 'déblocage ${monthYear(v.unlockDate!)}'
        : 'disponible à tout moment';
    return _whiteCard(
        onTap: () => _open(const VaultsScreen()),
        child: Row(children: [
          _iconTile(style.icon, style.color, style.soft),
          const SizedBox(width: 18),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Expanded(
                  child: Text(v.name, style: const TextStyle(
                    fontSize: 17, fontWeight: FontWeight.w700, color: AppColors.navy,
                  )),
                ),
                Text('${(v.progress * 100).round()} %', style: TextStyle(
                  fontSize: 17, fontWeight: FontWeight.w700, color: style.color,
                )),
              ]),
              const SizedBox(height: 10),
              ClipRRect(
                borderRadius: BorderRadius.circular(10),
                child: LinearProgressIndicator(
                  value: v.progress,
                  minHeight: 9,
                  color: style.color,
                  backgroundColor: AppColors.line,
                ),
              ),
              const SizedBox(height: 10),
              Text('${_amount(v.saved)} / ${fcfa(v.target)} FCFA · $unlock',
                style: const TextStyle(fontSize: 14, color: AppColors.muted)),
            ]),
          ),
        ]),
      );
  }

  Widget _emptyVaultCard() => _whiteCard(
        onTap: () => _open(const VaultsScreen()),
        child: Row(children: [
          _iconTile(Icons.add_rounded, AppColors.green, AppColors.greenSoft),
          const SizedBox(width: 18),
          const Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Créez votre premier coffre', style: TextStyle(
                fontSize: 17, fontWeight: FontWeight.w700, color: AppColors.navy,
              )),
              SizedBox(height: 4),
              Text('Mettez de l’argent de côté pour un projet, jusqu’à une date choisie.',
                style: TextStyle(fontSize: 14, color: AppColors.muted)),
            ]),
          ),
        ]),
      );

  // ---------- Prochaine cotisation ----------
  Widget _nextContributionCard(Tontine t) => _whiteCard(
        onTap: () => _open(const TontineScreen()),
        child: Row(children: [
          _iconTile(Icons.calendar_today_outlined, AppColors.blue, AppColors.blueSoft),
          const SizedBox(width: 18),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Prochaine cotisation de tontine',
                style: TextStyle(fontSize: 14, color: AppColors.muted)),
              const SizedBox(height: 2),
              Text('${t.name} · ${fcfa(t.contribution)} FCFA', style: const TextStyle(
                fontSize: 17, fontWeight: FontWeight.w800, color: AppColors.navy,
              )),
              const SizedBox(height: 2),
              Text(t.isLate ? 'En retard · ${longDate(t.nextDate!)}' : longDate(t.nextDate!),
                style: const TextStyle(
                  fontSize: 14, fontWeight: FontWeight.w500, color: AppColors.alert,
                )),
            ]),
          ),
          const Icon(Icons.chevron_right_rounded, color: AppColors.navy, size: 28),
        ]),
      );

  Widget _whiteCard({required Widget child, VoidCallback? onTap}) => Material(
        color: Colors.white,
        borderRadius: BorderRadius.circular(22),
        child: InkWell(
          borderRadius: BorderRadius.circular(22),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 26),
            child: child,
          ),
        ),
      );

  Widget _iconTile(IconData icon, Color color, Color background) => Container(
        width: 66,
        height: 66,
        decoration: BoxDecoration(
          color: background, borderRadius: BorderRadius.circular(16),
        ),
        child: Icon(icon, color: color, size: 30),
      );
}
