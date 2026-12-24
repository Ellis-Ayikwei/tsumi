import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:tsumi_kit/tsumi_kit.dart';

Json _user(String type) => {
      'id': 'u1',
      'email': 'a@example.com',
      'first_name': 'Test',
      'last_name': 'User',
      'phone_number': '+233241234567',
      'user_type': type,
    };

/// Answers like the server does. [next] is thrown once instead of an answer.
class _Api extends TsumiApi {
  _Api() : super(baseUrl: 'http://x', storagePrefix: 't');

  final sent = <Object?>[];
  String type = 'customer';
  ApiError? next;
  Json info = {
    'recovery_days': 30,
    'deletes_at': '2027-01-23T12:00:00Z',
    'balance_pesewas': 0,
    'pending_withdrawals_pesewas': 0,
    'running_errands': <Json>[],
  };

  T _answer<T>(T answer) {
    final error = next;
    next = null;
    if (error != null) throw error;
    return answer;
  }

  @override
  Future<dynamic> get(String path) async => path == '/auth/user/' ? _user(type) : info;

  @override
  Future<dynamic> post(String path, [Object? body]) async {
    sent.add(body);
    return _answer({'deletes_at': '2027-01-23T12:00:00Z'});
  }

  @override
  Future<SessionUser> login(String email, String password, {bool restore = false}) async {
    sent.add({'email': email, 'restore': restore});
    return _answer(SessionUser.fromJson(_user(type)));
  }
}

const _canKeep = 'This account will be deleted on 23 January 2027. You can still keep it until then.';

void main() {
  late _Api api;
  late SessionController session;

  /// The app at [path]. Deleting starts from a screen that shows who is signed in.
  Future<void> open(WidgetTester tester, String path, {String type = 'customer'}) async {
    tester.view.physicalSize = const Size(375 * 3, 1400 * 3);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    FlutterSecureStorage.setMockInitialValues({'t_access': 'a', 't_refresh': 'r'});
    api.type = type;
    session = SessionController(api, requiredType: type, wrongTypeMessage: 'wrong app');
    if (path == '/delete-account') await session.restore();
    Widget auth(bool signup) => AuthScreen(signup: signup, heading: 'Welcome back', tagline: 'Hello');
    final router = GoRouter(
      initialLocation: session.signedIn ? '/' : path,
      refreshListenable: session,
      redirect: (_, state) => !session.signedIn
          ? (state.matchedLocation == '/signup' ? null : '/login')
          : (state.matchedLocation == '/login' ? '/' : null),
      routes: [
        GoRoute(
          path: '/',
          builder: (_, __) => Consumer(builder: (_, ref, __) => Scaffold(body: Text('Hi ${currentUser(ref).firstName}'))),
        ),
        GoRoute(path: '/login', builder: (_, __) => auth(false)),
        GoRoute(path: '/signup', builder: (_, __) => auth(true)),
        GoRoute(path: '/delete-account', builder: (_, __) => const DeleteAccountScreen(errandPath: '/errands')),
        GoRoute(
          path: '/errands/:id',
          builder: (context, _) => Scaffold(body: TextButton(onPressed: context.pop, child: const Text('leave'))),
        ),
      ],
    );
    await tester.pumpWidget(ProviderScope(
      overrides: [apiProvider.overrideWithValue(api), sessionProvider.overrideWith((ref) => session)],
      child: MaterialApp.router(theme: tsumiTheme(Brightness.light), routerConfig: router),
    ));
    await tester.pumpAndSettle();
    if (session.signedIn) router.push(path).ignore();
    await tester.pumpAndSettle();
  }

  Finder button(String label) => find.widgetWithText(FilledButton, label);
  bool enabled(WidgetTester tester, String label) => tester.widget<FilledButton>(button(label)).enabled;
  Finder field(String label) => find.widgetWithText(TsumiField, label);
  Future<void> tap(WidgetTester tester, Finder what) async {
    await tester.tap(what);
    await tester.pumpAndSettle();
  }

  setUp(() => api = _Api());

  testWidgets('without money: a password is enough, and sign-in says until when it can be kept', (tester) async {
    await open(tester, '/delete-account');
    expect(find.text('Until 23 January 2027'), findsOneWidget);
    expect(find.textContaining('Where should your'), findsNothing);
    expect(enabled(tester, 'Delete account'), false);

    api.next = ApiError(400, 'validation_error', 'password: This password is incorrect.', details: [
      {'field': 'password', 'issue': 'This password is incorrect.'},
    ]);
    await tester.enterText(field('Your password'), 'wrong');
    await tester.pump();
    await tap(tester, button('Delete account'));
    expect(find.text('This password is incorrect.'), findsOneWidget);
    expect(session.signedIn, true);

    await tester.enterText(field('Your password'), 'right');
    await tap(tester, button('Delete account'));
    expect(api.sent, [
      {'password': 'wrong'},
      {'password': 'right'},
    ]);
    expect(session.signedIn, false);
    expect(await api.tokens.refresh(), isNull);
    expect(find.text('Your account is switched off'), findsOneWidget);
    expect(
      find.text("We'll delete it on 23 January 2027. To keep it, sign in before then and choose Keep my account."),
      findsOneWidget,
    );
  });

  testWidgets('money goes to the number they give, or stays if they say so', (tester) async {
    api.info = {...api.info, 'balance_pesewas': 12050, 'pending_withdrawals_pesewas': 500};
    await open(tester, '/delete-account', type: 'agent');
    expect(find.text('Where should your GHS 120.50 go?'), findsOneWidget);
    expect(find.text('GHS 5.00 is already on its way to your MoMo.'), findsOneWidget);
    await tester.enterText(field('Your password'), 'right');
    await tester.enterText(field('MoMo number'), ' ');
    await tester.pump();
    expect(enabled(tester, 'Delete account'), false);

    api.next = ApiError(409, 'conflict', 'An errand on this account is still running.');
    await tap(tester, find.text("I can't receive money on MoMo"));
    expect(find.text("Tsumi keeps the GHS 120.50. You can't get it back after your account is deleted."), findsOneWidget);
    await tap(tester, button('Delete account'));
    expect(find.text('An errand on this account is still running.'), findsOneWidget);

    await tap(tester, find.text('Send it to my MoMo instead'));
    await tester.enterText(field('MoMo number'), '0201234567');
    await tap(tester, find.text('Telecel Cash'));
    await tap(tester, button('Delete account'));
    expect(api.sent, [
      {'password': 'right', 'leave_money': true},
      {'password': 'right', 'network': 'telecel', 'momo_number': '0201234567'},
    ]);
    expect(find.textContaining('GHS 120.50 is on its way to your Telecel Cash number.'), findsOneWidget);
  });

  testWidgets('a running errand comes first, and is gone after coming back', (tester) async {
    final idle = api.info;
    api.info = {
      ...idle,
      'running_errands': [
        {'id': 'e1', 'title': 'Buy rice', 'status': 'open'},
      ],
    };
    await open(tester, '/delete-account');
    expect(find.text('Errands still running'), findsOneWidget);
    expect(button('Delete account'), findsNothing);
    await tap(tester, find.text('Buy rice'));
    api.info = idle;
    await tap(tester, find.text('leave'));
    expect(button('Delete account'), findsOneWidget);
  });

  testWidgets('signing in to an account that is being deleted asks before keeping it', (tester) async {
    await open(tester, '/login');
    await tester.enterText(field('Email'), 'a@example.com');
    await tester.enterText(field('Password'), 'right');
    final leaving = ApiError(409, 'account_being_deleted', _canKeep, meta: {'can_keep': true});
    api.next = leaving;
    await tap(tester, button('Sign in'));
    expect(find.text(_canKeep), findsOneWidget);
    await tap(tester, button('Not now'));
    expect(session.signedIn, false);

    api.next = leaving;
    await tap(tester, button('Sign in'));
    await tap(tester, button('Keep my account'));
    expect([for (final body in api.sent) (body! as Json)['restore']], [false, false, true]);
    expect(find.text('Hi Test'), findsOneWidget);
    expect(find.text('Your account is back.'), findsOneWidget);
  });

  testWidgets('one that can no longer be kept only says why', (tester) async {
    await open(tester, '/login');
    await tester.enterText(field('Email'), 'a@example.com');
    await tester.enterText(field('Password'), 'right');
    api.next = ApiError(409, 'account_being_deleted', "It can't be kept anymore.", meta: {'can_keep': false});
    await tap(tester, button('Sign in'));
    expect(find.text("It can't be kept anymore."), findsOneWidget);
    expect(button('Keep my account'), findsNothing);
  });

  testWidgets('signing up links to the terms and the privacy policy', (tester) async {
    await open(tester, '/signup');
    expect(find.textContaining('By creating an account you agree to our'), findsOneWidget);
    expect(find.text('Terms'), findsOneWidget);
    expect(find.text('Privacy policy'), findsOneWidget);
  });
}
