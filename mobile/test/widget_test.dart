import 'package:flutter_test/flutter_test.dart';
import 'package:ntemo_mobile/app.dart';

void main() {
  testWidgets('App renders correctly', (WidgetTester tester) async {
    await tester.pumpWidget(const NtemoApp());

    expect(find.text('Accueil'), findsWidgets);
    expect(find.text('Bienvenue'), findsOneWidget);
  });
}
