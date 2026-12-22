import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tsumi_customer/sheets/topup_sheet.dart';
import 'package:tsumi_kit/tsumi_kit.dart';

class _Api extends TsumiApi {
  _Api() : super(baseUrl: 'http://x', storagePrefix: 't');

  int checks = 0;
  String status = 'pending';
  Completer<void>? hold;

  Json get _deposit => {'reference': 'r1', 'amount_pesewas': 3000, 'status': status, 'authorization_url': 'http://x/pay'};

  @override
  Future<dynamic> post(String path, [Object? body]) async => _deposit;

  @override
  Future<dynamic> get(String path) async {
    checks++;
    await hold?.future;
    return _deposit;
  }
}

void main() {
  late _Api api;
  bool? paid;

  Future<void> open(WidgetTester tester) async {
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      const MethodChannel('plugins.flutter.io/url_launcher'),
      (_) async => true,
    );
    api = _Api();
    paid = null;
    await tester.pumpWidget(ProviderScope(
      overrides: [apiProvider.overrideWithValue(api)],
      child: MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (context) => TextButton(
              onPressed: () async => paid = await showTopUpSheet(context, initialPesewas: 3000),
              child: const Text('open'),
            ),
          ),
        ),
      ),
    ));
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Pay GHS 30.00'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
  }

  Future<void> wait(WidgetTester tester, int seconds) async {
    for (var i = 0; i < seconds; i++) {
      await tester.pump(const Duration(seconds: 1));
    }
  }

  testWidgets('polls fast, then slowly, checks on resume and still succeeds late', (tester) async {
    await open(tester);
    await wait(tester, 90);
    expect(api.checks, inInclusiveRange(44, 45));
    expect(find.text('Still confirming'), findsOneWidget);
    expect(find.text('Done'), findsOneWidget);

    var before = api.checks;
    await wait(tester, 30);
    expect(api.checks - before, 3);

    before = api.checks;
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pump();
    expect(api.checks - before, 1);

    api.status = 'succeeded';
    await wait(tester, 10);
    expect(find.text('Wallet topped up'), findsOneWidget);
    before = api.checks;
    await wait(tester, 30);
    expect(api.checks, before);
    await tester.tap(find.text('Done'));
    await tester.pumpAndSettle();
    expect(paid, true);
  });

  testWidgets('never overlaps checks, stops after 10 minutes and leaving early is not paid', (tester) async {
    await open(tester);
    api.hold = Completer<void>();
    await wait(tester, 10);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    expect(api.checks, 1);
    api.hold!.complete();
    api.hold = null;

    await wait(tester, 600);
    final before = api.checks;
    await wait(tester, 60);
    expect(api.checks, before);
    await tester.tap(find.text('Done'));
    await tester.pumpAndSettle();
    expect(paid, false);
  });
}
