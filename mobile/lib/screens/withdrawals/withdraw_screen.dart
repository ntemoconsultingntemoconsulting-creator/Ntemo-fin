import 'package:flutter/material.dart';

import '../argent/operation_argent_screen.dart';

/// « Retirer » : retrait mobile money vers le numéro vérifié du client.
class WithdrawScreen extends StatelessWidget {
  const WithdrawScreen({super.key});
  @override
  Widget build(BuildContext context) => const OperationArgentScreen(depot: false);
}
