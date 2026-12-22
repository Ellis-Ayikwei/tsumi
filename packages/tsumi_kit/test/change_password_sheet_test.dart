import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tsumi_kit/tsumi_kit.dart';

class _Api extends TsumiApi {
  _Api() : super(baseUrl: 'http://x', storagePrefix: 't');

  final bodies = <Object?>[];

  @override
  Future<dynamic> post(String path, [Object? body]) async {
    bodies.add(body);
    if (bodies.length == 1) {
      throw ApiError(400, 'validation_error', 'bad', details: [
        {'field': 'current_password', 'issue': 'Current password is incorrect.'},
      ]);
    }
    return null;
  }
}

void main() {
  testWidgets('checks length, shows server errors on the field and toasts on success', (tester) async {
    final api = _Api();
    await tester.pumpWidget(MaterialApp(
      // showToast sets a margin, which needs a floating snack bar.
      theme: ThemeData(snackBarTheme: const SnackBarThemeData(behavior: SnackBarBehavior.floating)),
      home: Scaffold(
        body: Builder(
          builder: (context) => TextButton(
            onPressed: () => showChangePasswordSheet(context, api: api),
            child: const Text('open'),
          ),
        ),
      ),
    ));
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    final current = find.widgetWithText(TextField, 'Current password');
    final next = find.widgetWithText(TextField, 'New password');
    final submit = find.widgetWithText(FilledButton, 'Change password');

    await tester.enterText(current, 'wrong');
    await tester.enterText(next, 'short');
    await tester.pump();
    await tester.tap(submit);
    await tester.pump();
    expect(find.text('Use at least 8 characters.'), findsOneWidget);
    expect(api.bodies, isEmpty);

    expect(tester.widget<TextField>(next).obscureText, true);
    await tester.tap(find.byTooltip('Show new password'));
    await tester.pump();
    expect(tester.widget<TextField>(next).obscureText, false);

    await tester.enterText(next, 'long enough pass');
    await tester.pump();
    await tester.tap(submit);
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(current).decoration!.errorText, 'Current password is incorrect.');
    expect(api.bodies.single, {'current_password': 'wrong', 'new_password': 'long enough pass'});

    await tester.tap(submit);
    await tester.pumpAndSettle();
    expect(current, findsNothing);
    expect(find.text('Password changed.'), findsOneWidget);
  });
}
