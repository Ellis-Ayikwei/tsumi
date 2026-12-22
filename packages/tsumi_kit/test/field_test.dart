import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tsumi_kit/tsumi_kit.dart';

void main() {
  testWidgets('the input itself is announced with its label, next to a usable suffix button', (tester) async {
    final handle = tester.ensureSemantics();
    final controller = TextEditingController();
    addTearDown(controller.dispose);
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: TsumiField(
          controller: controller,
          label: 'Password',
          suffix: IconButton(tooltip: 'Show password', icon: const Icon(TsumiIcons.show), onPressed: () {}),
        ),
      ),
    ));

    expect(find.semantics.byPredicate((n) => n.label == 'Password' && n.flagsCollection.isTextField), findsOne);
    expect(find.semantics.byLabel('Password'), findsOne);
    expect(find.byTooltip('Show password').hitTestable(), findsOneWidget);
    handle.dispose();
  });
}
