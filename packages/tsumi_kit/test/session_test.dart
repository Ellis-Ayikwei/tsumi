import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:tsumi_kit/tsumi_kit.dart';

Map<String, dynamic> _user(String type) => {
      'id': 'u1',
      'email': 'a@example.com',
      'first_name': 'Test',
      'last_name': 'User',
      'user_type': type,
    };

http.Response _json(Object body, [int status = 200]) =>
    http.Response(jsonEncode(body), status, headers: {'content-type': 'application/json'});

bool _isRefresh(http.Request r) => r.url.path.endsWith('/auth/refresh_token/');

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late int refreshCalls;
  late int unauthorizedCalls;

  Future<(TsumiApi, SessionController)> make(Future<http.Response> Function(http.Request) handler) async {
    FlutterSecureStorage.setMockInitialValues({'t_access': 'old', 't_refresh': 'r1'});
    refreshCalls = 0;
    unauthorizedCalls = 0;
    final api = TsumiApi(
      baseUrl: 'http://x',
      storagePrefix: 't',
      httpClient: MockClient((r) {
        if (_isRefresh(r)) refreshCalls++;
        return handler(r);
      }),
    );
    final session = SessionController(api, requiredType: 'customer', wrongTypeMessage: 'wrong app');
    final original = api.onUnauthorized;
    api.onUnauthorized = () {
      unauthorizedCalls++;
      original?.call();
    };
    return (api, session);
  }

  group('refresh failure that does not reject the token', () {
    final cases = <String, Future<http.Response> Function()>{
      'SocketException': () async => throw const SocketException('down'),
      'TimeoutException': () async => throw TimeoutException('slow'),
      '503': () async => http.Response('bad gateway', 503),
      '429': () async => http.Response('slow down', 429),
      'malformed 200': () async => http.Response('not json', 200),
    };
    for (final entry in cases.entries) {
      test(entry.key, () async {
        final (api, _) = await make((r) async => _isRefresh(r) ? await entry.value() : _json({}, 401));
        await expectLater(api.get('/wallet/'), throwsA(isA<ApiError>()));
        expect(await api.tokens.refresh(), 'r1');
        expect(await api.tokens.access(), 'old');
        expect(unauthorizedCalls, 0);
      });
    }

    test('network failure surfaces as network_error and 503 keeps its status', () async {
      final (api, _) = await make((r) async => _isRefresh(r) ? throw const SocketException('down') : _json({}, 401));
      await expectLater(api.get('/wallet/'), throwsA(isA<ApiError>().having((e) => e.code, 'code', 'network_error')));
      final (api2, _) = await make((r) async => _isRefresh(r) ? http.Response('x', 503) : _json({}, 401));
      await expectLater(api2.get('/wallet/'), throwsA(isA<ApiError>().having((e) => e.status, 'status', 503)));
    });
  });

  test('refresh rejected with 401 clears tokens and signs out once', () async {
    final (api, _) = await make((r) async => _isRefresh(r) ? _json({}, 401) : _json({}, 401));
    await expectLater(api.get('/wallet/'), throwsA(isA<ApiError>()));
    expect(await api.tokens.access(), isNull);
    expect(await api.tokens.refresh(), isNull);
    expect(unauthorizedCalls, 1);
  });

  test('two parallel 401s share one refresh and both succeed', () async {
    final (api, _) = await make((r) async {
      if (_isRefresh(r)) {
        await Future<void>.delayed(const Duration(milliseconds: 20));
        return _json({'access': 'new', 'refresh': 'r2'});
      }
      return r.headers['Authorization'] == 'Bearer new' ? _json({'ok': true}) : _json({}, 401);
    });
    final results = await Future.wait([api.get('/a/'), api.get('/b/')]);
    expect(results, everyElement(containsPair('ok', true)));
    expect(refreshCalls, 1);
    expect(await api.tokens.refresh(), 'r2');
  });

  test('parallel requests all see the same refresh failure', () async {
    final (api, _) = await make((r) async => _isRefresh(r) ? http.Response('x', 503) : _json({}, 401));
    final results = await Future.wait([
      api.get('/a/').then<Object?>((_) => null, onError: (Object e) => e),
      api.get('/b/').then<Object?>((_) => null, onError: (Object e) => e),
    ]);
    expect(refreshCalls, 1);
    expect(results, everyElement(isA<ApiError>().having((e) => e.status, 'status', 503)));
  });

  test('401 after a successful refresh still ends the session', () async {
    final (api, _) = await make((r) async => _isRefresh(r) ? _json({'access': 'new'}) : _json({}, 401));
    await expectLater(api.get('/wallet/'), throwsA(isA<ApiError>()));
    expect(await api.tokens.access(), isNull);
    expect(unauthorizedCalls, 1);
  });

  test('tokens replaced while refreshing are not overwritten', () async {
    late TsumiApi api;
    (api, _) = await make((r) async {
      if (_isRefresh(r)) {
        await api.tokens.clear();
        return _json({'access': 'new', 'refresh': 'r2'});
      }
      return _json({}, 401);
    });
    await expectLater(api.get('/wallet/'), throwsA(isA<ApiError>()));
    expect(await api.tokens.access(), isNull);
    expect(await api.tokens.refresh(), isNull);
  });

  group('restore', () {
    test('offline then retry succeeds and signs in', () async {
      var offline = true;
      final (_, session) = await make((r) async {
        if (offline) throw const SocketException('down');
        return _json(_user('customer'));
      });
      await session.restore();
      expect(session.ready, false);
      expect(session.signedIn, false);
      expect(session.restoreError?.code, 'network_error');

      offline = false;
      await session.restore();
      expect(session.ready, true);
      expect(session.signedIn, true);
      expect(session.restoreError, isNull);
    });

    test('overlapping calls run once', () async {
      var calls = 0;
      final (_, session) = await make((r) async {
        calls++;
        await Future<void>.delayed(const Duration(milliseconds: 10));
        return _json(_user('customer'));
      });
      await Future.wait([session.restore(), session.restore()]);
      expect(calls, 1);
    });

    test('rejected refresh ends signed out', () async {
      final (_, session) = await make((r) async => _json({}, 401));
      await session.restore();
      expect(session.ready, true);
      expect(session.signedIn, false);
      expect(session.restoreError, isNull);
    });

    test('wrong user type ends signed out', () async {
      final (api, session) = await make((r) async => r.url.path.endsWith('/auth/user/') ? _json(_user('agent')) : _json({}));
      await session.restore();
      expect(session.ready, true);
      expect(session.signedIn, false);
      expect(await api.tokens.access(), isNull);
    });
  });

  test('restore stays unfinished until its hold ends', () async {
    final (_, session) = await make((r) async => _json(_user('customer')));
    final hold = Completer<void>();
    final restored = session.restore(hold: hold.future);
    await pumpEventQueue();
    expect(session.signedIn, true);
    expect(session.restoring, true);

    hold.complete();
    await restored;
    expect(session.restoring, false);
  });

  testWidgets('SplashScreen offers Try again after a failed restore and recovers', (tester) async {
    var offline = true;
    final (_, session) = await make((r) async {
      if (offline) throw const SocketException('down');
      return _json(_user('customer'));
    });
    await tester.runAsync(session.restore);
    await tester.pumpWidget(ProviderScope(
      overrides: [sessionProvider.overrideWith((ref) => session)],
      child: const MaterialApp(home: SplashScreen()),
    ));
    expect(find.text('Try again'), findsOneWidget);

    offline = false;
    await tester.runAsync(() async {
      await tester.tap(find.text('Try again'));
      await Future<void>.delayed(const Duration(milliseconds: 50));
    });
    await tester.pump();
    expect(session.signedIn, true);
    expect(find.text('Try again'), findsNothing);
  });
}
