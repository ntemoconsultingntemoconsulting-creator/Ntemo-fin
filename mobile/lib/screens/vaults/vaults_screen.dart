import 'package:flutter/material.dart';
import '../../core/app_theme.dart';
import '../../core/format.dart';
import '../../core/widgets/app_widgets.dart';
import '../../data/models.dart';
import '../../data/repository.dart';
import '../savings/save_screen.dart';

class VaultsScreen extends StatefulWidget {
  const VaultsScreen({super.key});

  @override
  State<VaultsScreen> createState() => _VaultsScreenState();
}

class _VaultsScreenState extends State<VaultsScreen> {
  final _scroll = ScrollController();
  final _formKey = GlobalKey();
  final _nameCtrl = TextEditingController();
  final _amountCtrl = TextEditingController();
  final _dateCtrl = TextEditingController();
  DateTime? _unlockDate;
  bool _locked = true;
  bool _busy = false;
  late final Stream<List<Vault>> _stream = Repo.instance.watchVaults();

  @override
  void dispose() {
    _scroll.dispose();
    _nameCtrl.dispose();
    _amountCtrl.dispose();
    _dateCtrl.dispose();
    super.dispose();
  }

  void _scrollToForm() {
    final ctx = _formKey.currentContext;
    if (ctx != null) {
      Scrollable.ensureVisible(ctx,
        duration: const Duration(milliseconds: 400), curve: Curves.easeOut);
    }
  }

  Future<void> _pickDate() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: _unlockDate ?? DateTime(now.year + 1, now.month, now.day),
      firstDate: now,
      lastDate: DateTime(now.year + 30),
      helpText: 'Date de déblocage',
      cancelText: 'Annuler',
      confirmText: 'Valider',
    );
    if (picked == null) return;
    setState(() {
      _unlockDate = picked;
      _dateCtrl.text =
        '${picked.day.toString().padLeft(2, '0')}/${picked.month.toString().padLeft(2, '0')}/${picked.year}';
    });
  }

  Future<void> _createVault(int count) async {
    final name = _nameCtrl.text.trim();
    final amount = parseAmount(_amountCtrl.text);
    if (name.isEmpty || amount <= 0 || (_locked && _unlockDate == null)) {
      showSnack(context, _locked
          ? 'Renseignez le nom, le montant cible et la date de déblocage.'
          : 'Renseignez le nom et le montant cible.');
      return;
    }
    setState(() => _busy = true);
    try {
      await Repo.instance.createVault(
        name: name,
        target: amount,
        unlockDate: _locked ? _unlockDate : null,
        locked: _locked,
        colorIndex: count,
      );
      if (!mounted) return;
      setState(() {
        _nameCtrl.clear();
        _amountCtrl.clear();
        _dateCtrl.clear();
        _unlockDate = null;
        _locked = true;
      });
      FocusScope.of(context).unfocus();
      showSnack(context, 'Coffre « $name » créé.', color: AppColors.green);
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), color: AppColors.red);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        backgroundColor: AppColors.background,
        body: SafeArea(
          child: Column(children: [
            _header(context),
            Expanded(
              child: StreamView<List<Vault>>(
                stream: _stream,
                builder: (context, vaults) => ListView(
                  controller: _scroll,
                  padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
                  children: [
                    _summaryCard(vaults),
                    const SizedBox(height: 18),
                    if (vaults.isEmpty) ...[
                      appCard(const EmptyState(
                        icon: Icons.savings_outlined,
                        title: 'Aucun coffre pour le moment',
                        message: 'Créez un coffre pour épargner vers un objectif précis.',
                      )),
                      const SizedBox(height: 16),
                    ],
                    for (final v in vaults) ...[
                      _vaultCard(v),
                      const SizedBox(height: 16),
                    ],
                    _newVaultForm(vaults.length),
                  ],
                ),
              ),
            ),
          ]),
        ),
      );

  // ---------- En-tête blanc : retour + titre + bouton + ----------
  Widget _header(BuildContext context) {
    final canPop = Navigator.of(context).canPop();
    return Container(
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 18),
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border(bottom: BorderSide(color: AppColors.line)),
      ),
      child: Row(children: [
        if (canPop) ...[
          IconButton(
            onPressed: () => Navigator.of(context).pop(),
            icon: const Icon(Icons.chevron_left_rounded, color: AppColors.navy, size: 30),
          ),
          const SizedBox(width: 8),
        ] else
          const SizedBox(width: 8),
        const Expanded(
          child: Text('Mes coffres', style: TextStyle(
            fontSize: 24, fontWeight: FontWeight.w800, color: AppColors.navy,
          )),
        ),
        Material(
          color: AppColors.green,
          shape: const CircleBorder(),
          child: InkWell(
            customBorder: const CircleBorder(),
            onTap: _scrollToForm,
            child: const SizedBox(
              width: 66, height: 66,
              child: Icon(Icons.add_rounded, color: Colors.white, size: 34),
            ),
          ),
        ),
      ]),
    );
  }

  // ---------- Carte récapitulative bleu marine ----------
  Widget _summaryCard(List<Vault> vaults) => Container(
        padding: const EdgeInsets.fromLTRB(28, 26, 28, 26),
        decoration: BoxDecoration(
          color: AppColors.navy,
          borderRadius: BorderRadius.circular(24),
        ),
        child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Total dans les coffres', style: TextStyle(
                color: Colors.white.withValues(alpha: .85), fontSize: 15,
              )),
              const SizedBox(height: 6),
              FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: Text('${fcfa(vaults.fold<int>(0, (s, v) => s + v.saved))} FCFA', style: const TextStyle(
                  color: Colors.white, fontSize: 30, fontWeight: FontWeight.w800,
                )),
              ),
            ]),
          ),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text('Coffres actifs', style: TextStyle(
              color: Colors.white.withValues(alpha: .85), fontSize: 15,
            )),
            const SizedBox(height: 6),
            Text('${vaults.length}', style: const TextStyle(
              color: Colors.white, fontSize: 30, fontWeight: FontWeight.w800,
            )),
          ]),
        ]),
      );

  // ---------- Carte d'un coffre ----------
  Widget _vaultCard(Vault v) {
    final style = vaultPalette[v.colorIndex % vaultPalette.length];
    final locked = !v.isFree;
    return GestureDetector(
      onTap: () => Navigator.push(context,
        MaterialPageRoute(builder: (_) => SaveScreen(initialVaultId: v.id))),
      child: Container(
        padding: const EdgeInsets.fromLTRB(24, 22, 24, 22),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(22),
        ),
        child: Row(children: [
          Container(
            width: 70, height: 70,
            decoration: BoxDecoration(
              color: style.soft, borderRadius: BorderRadius.circular(16),
            ),
            child: Icon(style.icon, color: style.color, size: 30),
          ),
          const SizedBox(width: 18),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Expanded(
                  child: Text(v.name, style: const TextStyle(
                    fontSize: 18, fontWeight: FontWeight.w700, color: AppColors.navy,
                  )),
                ),
                _statusPill(locked),
              ]),
              const SizedBox(height: 8),
              ClipRRect(
                borderRadius: BorderRadius.circular(10),
                child: LinearProgressIndicator(
                  value: v.progress,
                  minHeight: 9,
                  color: style.color,
                  backgroundColor: AppColors.line,
                ),
              ),
              const SizedBox(height: 8),
              Row(children: [
                Expanded(
                  child: Text('${fcfa(v.saved)} / ${fcfa(v.target)} FCFA',
                    style: const TextStyle(fontSize: 14, color: AppColors.muted)),
                ),
                Text('${(v.progress * 100).round()} %', style: TextStyle(
                  fontSize: 14, fontWeight: FontWeight.w700, color: style.color,
                )),
              ]),
              const SizedBox(height: 4),
              Text('Déblocage : ${v.locked && v.unlockDate != null ? dateShort(v.unlockDate!) : 'À tout moment'}',
                style: const TextStyle(fontSize: 14, color: AppColors.muted)),
            ]),
          ),
        ]),
      ),
    );
  }

  Widget _statusPill(bool locked) {
    final color = locked ? AppColors.blue : AppColors.green;
    final bg = locked ? AppColors.blueSoft : AppColors.greenSoft;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(20)),
      child: Text(locked ? 'Bloqué' : 'Libre', style: TextStyle(
        color: color, fontSize: 13, fontWeight: FontWeight.w700,
      )),
    );
  }

  // ---------- Formulaire « Nouveau coffre » ----------
  Widget _newVaultForm(int count) => Container(
        key: _formKey,
        padding: const EdgeInsets.fromLTRB(24, 24, 24, 24),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(22),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Nouveau coffre', style: TextStyle(
            fontSize: 19, fontWeight: FontWeight.w800, color: AppColors.navy,
          )),
          const SizedBox(height: 18),
          _label('Nom du coffre'),
          _input(_nameCtrl, 'Ex. Voyage'),
          const SizedBox(height: 16),
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                _label('Montant cible (FCFA)'),
                _input(_amountCtrl, '200 000', type: TextInputType.number),
              ]),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                _label('Date de déblocage'),
                _input(_dateCtrl, _locked ? 'JJ/MM/AAAA' : 'Libre',
                  readOnly: true, onTap: _locked ? _pickDate : null),
              ]),
            ),
          ]),
          const SizedBox(height: 8),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            value: _locked,
            activeTrackColor: AppColors.green,
            onChanged: (v) => setState(() {
              _locked = v;
              if (!v) {
                _unlockDate = null;
                _dateCtrl.clear();
              }
            }),
            title: const Text('Bloquer jusqu’à la date', style: TextStyle(
              fontSize: 16, fontWeight: FontWeight.w700, color: AppColors.navy,
            )),
            subtitle: const Text('Sinon, retrait possible à tout moment',
              style: TextStyle(fontSize: 13, color: AppColors.muted)),
          ),
          const SizedBox(height: 16),
          PrimaryButton(
            label: 'Créer le coffre',
            height: 62,
            busy: _busy,
            onPressed: () => _createVault(count),
          ),
        ]),
      );

  Widget _label(String text) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: Text(text, style: const TextStyle(fontSize: 15, color: AppColors.muted)),
      );

  Widget _input(TextEditingController ctrl, String hint, {
    TextInputType type = TextInputType.text,
    bool readOnly = false,
    VoidCallback? onTap,
  }) {
    final border = OutlineInputBorder(
      borderRadius: BorderRadius.circular(14),
      borderSide: const BorderSide(color: Color(0xFFD5DCE8)),
    );
    return TextField(
      controller: ctrl,
      keyboardType: type,
      inputFormatters: type == TextInputType.number ? [AmountInputFormatter()] : null,
      readOnly: readOnly,
      onTap: onTap,
      style: const TextStyle(fontSize: 17, color: AppColors.ink),
      decoration: InputDecoration(
        hintText: hint,
        hintStyle: const TextStyle(fontSize: 17, color: AppColors.muted),
        filled: true,
        fillColor: Colors.white,
        contentPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 20),
        border: border,
        enabledBorder: border,
        focusedBorder: border.copyWith(
          borderSide: const BorderSide(color: AppColors.green, width: 1.5),
        ),
      ),
    );
  }
}
