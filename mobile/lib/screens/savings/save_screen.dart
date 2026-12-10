import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../core/app_theme.dart';
import '../../core/format.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/pin_dialog.dart';
import '../../data/models.dart';
import '../../data/repository.dart';
import '../../data/session.dart';

class SaveScreen extends StatefulWidget {
  /// Coffre présélectionné comme destination (sinon le premier coffre).
  final String? initialVaultId;
  const SaveScreen({super.key, this.initialVaultId});
  @override
  State<SaveScreen> createState() => _SaveScreenState();
}

class _SaveScreenState extends State<SaveScreen> {
  static const _presets = [5000, 10000, 25000, 50000];
  /// Identifiant de destination pour le solde disponible.
  static const _balanceId = '_balance';

  final _amountCtrl = TextEditingController(text: '25 000');
  int _amount = 25000;
  Wallet? _wallet;
  String? _destinationId;
  bool _busy = false;
  late final Stream<List<Vault>> _vaultsStream = Repo.instance.watchVaults();

  @override
  void initState() {
    super.initState();
    _destinationId = widget.initialVaultId;
  }

  @override
  void dispose() {
    _amountCtrl.dispose();
    super.dispose();
  }

  void _setPreset(int value) {
    setState(() => _amount = value);
    _amountCtrl.text = fcfa(value);
  }

  void _onAmountChanged(String text) => setState(() => _amount = parseAmount(text));

  Future<void> _addWallet() async {
    final wallet = await showModalBottomSheet<Wallet>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      backgroundColor: Colors.white,
      builder: (_) => const _AddWalletSheet(),
    );
    if (wallet == null || !mounted) return;
    try {
      await Repo.instance.addWallet(wallet);
      if (mounted) setState(() => _wallet = wallet);
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), color: AppColors.red);
    }
  }

  Future<void> _confirm(AppUser user, Wallet? wallet, Vault? vault) async {
    if (_amount <= 0) {
      showSnack(context, 'Saisissez un montant à déposer.');
      return;
    }
    if (wallet == null) {
      showSnack(context, 'Ajoutez un numéro Mobile Money.');
      return;
    }
    if (!await verifyPin(context, user) || !mounted) return;
    setState(() => _busy = true);
    try {
      await Repo.instance.deposit(amount: _amount, wallet: wallet, vault: vault);
      if (!mounted) return;
      showSnack(context,
        '${fcfa(_amount)} FCFA déposés depuis ${wallet.operator} vers '
        '${vault?.name ?? 'votre solde disponible'}.',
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
    final wallet = user.wallets.contains(_wallet)
        ? _wallet
        : (user.wallets.isEmpty ? null : user.wallets.first);
    return Scaffold(
        backgroundColor: AppColors.background,
        body: SafeArea(
          child: Column(children: [
            const ScreenHeader(title: 'Épargner'),
            Expanded(
              child: StreamView<List<Vault>>(
                stream: _vaultsStream,
                builder: (context, vaults) {
                  final vault = _resolveVault(vaults);
                  final destinationId = vault?.id ?? _balanceId;
                  return ListView(
                padding: const EdgeInsets.fromLTRB(20, 24, 20, 28),
                children: [
                  const Text('Montant à déposer',
                    style: TextStyle(fontSize: 15, color: AppColors.muted)),
                  const SizedBox(height: 12),
                  _amountCard(),
                  const SizedBox(height: 14),
                  Row(children: [
                    for (var i = 0; i < _presets.length; i++) ...[
                      if (i > 0) const SizedBox(width: 10),
                      _presetChip(_presets[i]),
                    ],
                  ]),
                  const SizedBox(height: 24),
                  _label('Depuis'),
                  for (final w in user.wallets) ...[
                    _walletCard(w, w == wallet),
                    const SizedBox(height: 12),
                  ],
                  TextButton.icon(
                    onPressed: _addWallet,
                    icon: const Icon(Icons.add_rounded, color: AppColors.green),
                    label: const Text('Ajouter un numéro Mobile Money', style: TextStyle(
                      color: AppColors.green, fontWeight: FontWeight.w700,
                    )),
                  ),
                  const SizedBox(height: 12),
                  _label('Vers'),
                  _destinationPicker(vaults, destinationId),
                  const SizedBox(height: 20),
                  _summaryCard(),
                  const SizedBox(height: 20),
                  PrimaryButton(
                    label: 'Confirmer avec mon code PIN',
                    busy: _busy,
                    onPressed: () => _confirm(user, wallet, vault),
                  ),
                  const SizedBox(height: 14),
                  const Text('Vous recevrez une demande de validation de votre opérateur.',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 14, color: AppColors.muted)),
                ],
              );
                },
              ),
            ),
          ]),
        ),
      );
  }

  /// Coffre choisi, premier coffre par défaut, ou null pour le solde disponible.
  Vault? _resolveVault(List<Vault> vaults) {
    if (_destinationId == _balanceId) return null;
    for (final v in vaults) {
      if (v.id == _destinationId) return v;
    }
    return vaults.isEmpty ? null : vaults.first;
  }

  Widget _label(String text) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: Text(text, style: const TextStyle(
          fontSize: 16, fontWeight: FontWeight.w700, color: AppColors.navy,
        )),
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

  Widget _presetChip(int value) {
    final selected = _amount == value;
    return Expanded(
      child: GestureDetector(
        onTap: () => _setPreset(value),
        child: Container(
          height: 64,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: selected ? AppColors.greenSoft : Colors.white,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(
              color: selected ? AppColors.green : const Color(0xFFD5DCE8),
              width: selected ? 2 : 1,
            ),
          ),
          child: FittedBox(
            fit: BoxFit.scaleDown,
            child: Text(fcfa(value), style: TextStyle(
              fontSize: 16, fontWeight: FontWeight.w700,
              color: selected ? AppColors.green : AppColors.navy,
            )),
          ),
        ),
      ),
    );
  }

  // ---------- Opérateurs ----------
  Widget _walletCard(Wallet w, bool selected) {
    final mtn = w.operator.startsWith('MTN');
    return GestureDetector(
      onTap: () => setState(() => _wallet = w),
      child: Container(
        padding: const EdgeInsets.fromLTRB(22, 18, 22, 18),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(
            color: selected ? AppColors.green : const Color(0xFFD5DCE8),
            width: selected ? 2 : 1,
          ),
        ),
        child: Row(children: [
          Container(
            width: 60, height: 60,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: mtn ? const Color(0xFFC99700) : AppColors.red,
              borderRadius: BorderRadius.circular(12),
            ),
            child: Text(mtn ? 'MT' : 'AI', style: const TextStyle(
              color: Colors.white, fontSize: 15, fontWeight: FontWeight.w700,
            )),
          ),
          const SizedBox(width: 18),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(w.operator, style: const TextStyle(
                fontSize: 17, fontWeight: FontWeight.w700, color: AppColors.navy,
              )),
              const SizedBox(height: 2),
              Text(w.masked, style: const TextStyle(fontSize: 15, color: AppColors.muted)),
            ]),
          ),
          Container(
            width: 36, height: 36,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              border: Border.all(
                color: selected ? AppColors.green : const Color(0xFFB8C2D3),
                width: 2,
              ),
            ),
            child: selected
                ? Center(
                    child: Container(
                      width: 16, height: 16,
                      decoration: const BoxDecoration(
                        color: AppColors.green, shape: BoxShape.circle,
                      ),
                    ),
                  )
                : null,
          ),
        ]),
      ),
    );
  }

  // ---------- Destination ----------
  Widget _destinationPicker(List<Vault> vaults, String value) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 6),
        decoration: BoxDecoration(
          color: Colors.white, borderRadius: BorderRadius.circular(18),
        ),
        child: DropdownButtonHideUnderline(
          child: DropdownButton<String>(
            value: value,
            isExpanded: true,
            borderRadius: BorderRadius.circular(16),
            dropdownColor: Colors.white,
            icon: const Icon(Icons.keyboard_arrow_down_rounded,
              color: AppColors.navy, size: 28),
            style: const TextStyle(
              fontSize: 17, fontWeight: FontWeight.w700, color: AppColors.navy,
            ),
            items: [
              for (final v in vaults)
                DropdownMenuItem(value: v.id,
                  child: Text('Coffre · ${v.name}', overflow: TextOverflow.ellipsis)),
              const DropdownMenuItem(value: _balanceId, child: Text('Solde disponible')),
            ],
            onChanged: (v) => setState(() => _destinationId = v),
          ),
        ),
      );

  // ---------- Récapitulatif ----------
  Widget _summaryCard() => Container(
        padding: const EdgeInsets.fromLTRB(22, 18, 22, 18),
        decoration: BoxDecoration(
          color: Colors.white, borderRadius: BorderRadius.circular(20),
        ),
        child: Column(children: [
          _summaryRow('Montant', '${fcfa(_amount)} FCFA'),
          _summaryRow('Frais opérateur', Session.configOf(context).operatorFee),
          _summaryRow('Compte crédité chez', Session.configOf(context).emfName),
        ]),
      );

  Widget _summaryRow(String label, String value) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(children: [
          Expanded(child: Text(label,
            style: const TextStyle(fontSize: 16, color: AppColors.muted))),
          Text(value, style: const TextStyle(
            fontSize: 16, fontWeight: FontWeight.w700, color: AppColors.navy,
          )),
        ]),
      );
}

// ---------- Ajout d'un numéro Mobile Money ----------
class _AddWalletSheet extends StatefulWidget {
  const _AddWalletSheet();
  @override
  State<_AddWalletSheet> createState() => _AddWalletSheetState();
}

class _AddWalletSheetState extends State<_AddWalletSheet> {
  final _numberCtrl = TextEditingController();
  String _operator = mobileOperators.first;

  @override
  void dispose() {
    _numberCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Padding(
        padding: EdgeInsets.fromLTRB(24, 0, 24, 24 + MediaQuery.of(context).viewInsets.bottom),
        child: Column(mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Nouveau numéro', style: TextStyle(
            fontSize: 20, fontWeight: FontWeight.w800, color: AppColors.navy,
          )),
          const SizedBox(height: 18),
          ChoiceRow(
            options: mobileOperators,
            value: _operator,
            onChanged: (o) => setState(() => _operator = o),
          ),
          const SizedBox(height: 16),
          formLabel('Numéro de téléphone'),
          FormInput(_numberCtrl, '06 123 45 67',
            type: TextInputType.phone,
            formatters: [FilteringTextInputFormatter.allow(RegExp(r'[\d +]'))]),
          const SizedBox(height: 22),
          PrimaryButton(
            label: 'Ajouter',
            height: 62,
            onPressed: () {
              final number = _numberCtrl.text.replaceAll(RegExp(r'\D'), '');
              if (number.length < 8) {
                showSnack(context, 'Numéro de téléphone invalide.');
                return;
              }
              Navigator.pop(context, Wallet(_operator, number));
            },
          ),
        ]),
      );
}
