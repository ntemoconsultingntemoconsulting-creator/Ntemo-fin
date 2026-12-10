import 'package:flutter/material.dart';
import '../../core/app_theme.dart';
import '../../core/format.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/pin_dialog.dart';
import '../../data/models.dart';
import '../../data/repository.dart';
import '../../data/session.dart';

/// Source de retrait : solde disponible (vault == null) ou coffre libre.
class _Source {
  final String label;
  final int available;
  final Vault? vault;
  const _Source(this.label, this.available, this.vault);
  String get id => vault?.id ?? '_balance';
}

class WithdrawScreen extends StatefulWidget {
  const WithdrawScreen({super.key});

  @override
  State<WithdrawScreen> createState() => _WithdrawScreenState();
}

class _WithdrawScreenState extends State<WithdrawScreen> {
  final _amountCtrl = TextEditingController();
  int _amount = 0;
  String _sourceId = '_balance';
  Wallet? _wallet;
  bool _busy = false;
  late final Stream<List<Vault>> _vaultsStream = Repo.instance.watchVaults();
  /// Montant déjà retiré aujourd'hui (plafond journalier).
  int _withdrawnToday = 0;

  @override
  void initState() {
    super.initState();
    _loadToday();
  }

  Future<void> _loadToday() async {
    try {
      final total = await Repo.instance.withdrawnToday();
      if (mounted) setState(() => _withdrawnToday = total);
    } catch (_) {/* le contrôle final est refait à la validation */}
  }

  @override
  void dispose() {
    _amountCtrl.dispose();
    super.dispose();
  }

  void _onAmountChanged(String text) => setState(() => _amount = parseAmount(text));

  List<_Source> _sources(AppUser user, List<Vault> vaults) => [
        _Source('Solde disponible', user.balance, null),
        for (final v in vaults.where((v) => v.isFree && v.saved > 0))
          _Source('Coffre · ${v.name}', v.saved, v),
      ];

  /// Message d'erreur bloquant, ou null si le montant est valide.
  String? _error(_Source source, int dailyLimit) {
    if (_amount <= 0) return 'Saisissez un montant à retirer.';
    if (_amount > source.available) {
      return 'Montant supérieur au solde de la source choisie (${fcfa(source.available)} FCFA).';
    }
    final left = dailyLimit - _withdrawnToday;
    if (_amount > left) {
      return left <= 0
          ? 'Plafond journalier atteint (${fcfa(dailyLimit)} FCFA).'
          : 'Montant supérieur à votre plafond journalier restant (${fcfa(left)} FCFA).';
    }
    return null;
  }

  Future<void> _submit(AppUser user, _Source source, Wallet? wallet, int dailyLimit) async {
    final error = _error(source, dailyLimit);
    if (error != null) {
      showSnack(context, error);
      return;
    }
    if (wallet == null) {
      showSnack(context, 'Ajoutez un numéro Mobile Money depuis l’écran Épargner.');
      return;
    }
    if (!await verifyPin(context, user) || !mounted) return;
    setState(() => _busy = true);
    try {
      final needsEmf = await Repo.instance.withdraw(
        amount: _amount,
        wallet: wallet,
        vault: source.vault,
        emfThreshold: Session.configOf(context).emfThreshold,
      );
      if (!mounted) return;
      showSnack(context,
        needsEmf
            ? 'Demande de retrait de ${fcfa(_amount)} FCFA envoyée pour validation par l’EMF.'
            : 'Retrait de ${fcfa(_amount)} FCFA envoyé vers ${wallet.operator}.',
        color: AppColors.green);
      Navigator.of(context).maybePop();
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), color: AppColors.red);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = Session.userOf(context);
    final config = Session.configOf(context);
    final dailyLimit = config.limitForLevel(user.kycLevel);
    final emfThreshold = config.emfThreshold;
    final wallet = user.wallets.contains(_wallet)
        ? _wallet
        : (user.wallets.isEmpty ? null : user.wallets.first);
    return Scaffold(
      backgroundColor: AppColors.background,
      body: SafeArea(
        child: Column(children: [
          const ScreenHeader(title: 'Retirer'),
          Expanded(
            child: StreamView<List<Vault>>(
              stream: _vaultsStream,
              builder: (context, vaults) {
                final sources = _sources(user, vaults);
                final source = sources.firstWhere((s) => s.id == _sourceId,
                  orElse: () => sources.first);
                final withdrawable = sources.fold<int>(0, (s, e) => s + e.available);
                final error = _error(source, dailyLimit);
                return ListView(
              padding: const EdgeInsets.fromLTRB(20, 24, 20, 28),
              children: [
                _whiteBox(Row(children: [
                  const Expanded(
                    child: Text('Disponible et coffres libres',
                      style: TextStyle(fontSize: 16, color: AppColors.muted)),
                  ),
                  Text('${fcfa(withdrawable)} FCFA', style: const TextStyle(
                    fontSize: 16, fontWeight: FontWeight.w800, color: AppColors.navy,
                  )),
                ]), padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 20)),
                const SizedBox(height: 22),
                const Text('Montant à retirer',
                  style: TextStyle(fontSize: 15, color: AppColors.muted)),
                const SizedBox(height: 12),
                _amountCard(),
                if (error != null && _amount > 0) ...[
                  const SizedBox(height: 14),
                  _notice(error, AppColors.red, AppColors.redSoft),
                ] else if (_amount > emfThreshold) ...[
                  const SizedBox(height: 14),
                  _notice(
                    'Ce retrait dépasse ${fcfa(emfThreshold)} FCFA : il sera validé par '
                    '${config.emfName} avant l’envoi.',
                    const Color(0xFFB8650E), AppColors.orangeSoft,
                  ),
                ],
                const SizedBox(height: 24),
                _label('Depuis'),
                _sourcePicker(sources, source),
                const SizedBox(height: 24),
                _label('Vers'),
                if (wallet == null)
                  _whiteBox(const Text('Aucun numéro Mobile Money enregistré.',
                    style: TextStyle(fontSize: 16, color: AppColors.muted)))
                else
                  _walletPicker(user.wallets, wallet),
                const SizedBox(height: 20),
                _checksCard(user.kycLevel, dailyLimit, emfThreshold, config.operatorFee),
                const SizedBox(height: 20),
                PrimaryButton(
                  label: 'Valider avec mon code PIN',
                  busy: _busy,
                  onPressed: () => _submit(user, source, wallet, dailyLimit),
                ),
              ],
            );
              },
            ),
          ),
        ]),
      ),
    );
  }

  Widget _whiteBox(Widget child, {EdgeInsets? padding}) => Container(
        padding: padding ?? const EdgeInsets.all(22),
        decoration: BoxDecoration(
          color: Colors.white, borderRadius: BorderRadius.circular(20),
        ),
        child: child,
      );

  Widget _label(String text) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: Text(text, style: const TextStyle(
          fontSize: 16, fontWeight: FontWeight.w700, color: AppColors.navy,
        )),
      );

  Widget _notice(String text, Color color, Color bg) => Container(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
        decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(14)),
        child: Text(text, style: TextStyle(fontSize: 15, color: color, height: 1.5)),
      );

  // ---------- Montant ----------
  Widget _amountCard() => Container(
        padding: const EdgeInsets.fromLTRB(26, 18, 26, 18),
        decoration: BoxDecoration(
          color: Colors.white, borderRadius: BorderRadius.circular(22),
        ),
        child: Row(children: [
          Expanded(
            child: TextField(
              controller: _amountCtrl,
              onChanged: _onAmountChanged,
              keyboardType: TextInputType.number,
              inputFormatters: [AmountInputFormatter()],
              style: const TextStyle(
                fontSize: 44, fontWeight: FontWeight.w800, color: AppColors.navy,
              ),
              decoration: const InputDecoration(
                border: InputBorder.none,
                isDense: true,
                hintText: '0',
                hintStyle: TextStyle(color: AppColors.line),
              ),
            ),
          ),
          const SizedBox(width: 12),
          const Text('FCFA', style: TextStyle(
            fontSize: 21, fontWeight: FontWeight.w700, color: AppColors.muted,
          )),
          const SizedBox(width: 40),
        ]),
      );

  // ---------- Depuis ----------
  Widget _sourcePicker(List<_Source> sources, _Source source) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 6),
        decoration: BoxDecoration(
          color: Colors.white, borderRadius: BorderRadius.circular(18),
        ),
        child: DropdownButtonHideUnderline(
          child: DropdownButton<String>(
            value: source.id,
            isExpanded: true,
            borderRadius: BorderRadius.circular(16),
            dropdownColor: Colors.white,
            icon: const Icon(Icons.keyboard_arrow_down_rounded,
              color: AppColors.navy, size: 28),
            style: const TextStyle(
              fontSize: 17, fontWeight: FontWeight.w700, color: AppColors.navy,
            ),
            items: [
              for (final s in sources)
                DropdownMenuItem(value: s.id,
                  child: Text('${s.label} · ${fcfa(s.available)} FCFA',
                    overflow: TextOverflow.ellipsis)),
            ],
            onChanged: (v) => setState(() => _sourceId = v ?? _sourceId),
          ),
        ),
      );

  // ---------- Vers ----------
  Widget _walletPicker(List<Wallet> wallets, Wallet wallet) => PopupMenuButton<Wallet>(
        onSelected: (w) => setState(() => _wallet = w),
        color: Colors.white,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        itemBuilder: (_) => [
          for (final w in wallets)
            PopupMenuItem(value: w, child: Text('${w.operator} · ${w.masked}')),
        ],
        child: _whiteBox(Row(children: [
          Expanded(
            child: Text('${wallet.operator} · ${wallet.masked}',
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                fontSize: 17, fontWeight: FontWeight.w700, color: AppColors.navy,
              )),
          ),
          const SizedBox(width: 10),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            decoration: BoxDecoration(
              color: AppColors.greenSoft, borderRadius: BorderRadius.circular(20),
            ),
            child: const Text('Numéro vérifié', style: TextStyle(
              fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.green,
            )),
          ),
        ]), padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 18)),
      );

  // ---------- Avant validation ----------
  Widget _checksCard(int level, int dailyLimit, int emfThreshold, String fee) =>
      _whiteBox(Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Avant validation', style: TextStyle(
            fontSize: 17, fontWeight: FontWeight.w700, color: AppColors.navy,
          )),
          const SizedBox(height: 8),
          _row('Plafond journalier (niveau $level)', '${fcfa(dailyLimit)} FCFA'),
          if (_withdrawnToday > 0)
            _row('Déjà retiré aujourd’hui', '${fcfa(_withdrawnToday)} FCFA'),
          _row('Frais opérateur', fee),
          _row('Au-delà de ${fcfa(emfThreshold)} FCFA', 'Validation par l’EMF',
            valueColor: const Color(0xFFB8650E)),
        ],
      ), padding: const EdgeInsets.fromLTRB(22, 20, 22, 18));

  Widget _row(String label, String value, {Color valueColor = AppColors.navy}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 5),
        child: Row(children: [
          Expanded(child: Text(label,
            style: const TextStyle(fontSize: 16, color: AppColors.muted))),
          const SizedBox(width: 10),
          Text(value, style: TextStyle(
            fontSize: 16, fontWeight: FontWeight.w700, color: valueColor,
          )),
        ]),
      );
}
