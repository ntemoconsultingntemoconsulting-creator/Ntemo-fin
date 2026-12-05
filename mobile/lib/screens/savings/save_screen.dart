import 'package:flutter/material.dart';

import '../argent/operation_argent_screen.dart';

/// « Épargner » : dépôt mobile money sur le compte d'épargne.
class SaveScreen extends StatelessWidget {
  const SaveScreen({super.key});
  @override
  Widget build(BuildContext context) => const OperationArgentScreen(depot: true);
}
