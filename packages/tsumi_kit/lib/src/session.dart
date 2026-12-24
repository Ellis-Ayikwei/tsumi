import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'api/api_client.dart';
import 'api/models.dart';

/// Override in main(): `apiProvider.overrideWithValue(api)`.
final apiProvider = Provider<TsumiApi>((ref) => throw UnimplementedError('Override apiProvider in main()'));

/// Override in main() with the app's SessionController.
final sessionProvider =
    ChangeNotifierProvider<SessionController>((ref) => throw UnimplementedError('Override sessionProvider in main()'));

/// Who is signed in. The stored token is never trusted on its own: restore()
/// re-fetches the user, and accounts of the wrong type are signed out.
class SessionController extends ChangeNotifier {
  SessionController(this.api, {required this.requiredType, required this.wrongTypeMessage}) {
    api.onUnauthorized = _signedOut;
  }

  final TsumiApi api;
  final String requiredType;
  final String wrongTypeMessage;

  SessionUser? _user;
  bool _signedIn = false;
  bool _ready = false;
  bool _restoring = false;
  ApiError? _restoreError;
  String? _farewell;

  /// Stays known after signing out, because the screens that show it are still sliding away.
  SessionUser? get user => _user;
  bool get signedIn => _signedIn;
  bool get ready => _ready;
  bool get restoring => _restoring;

  /// Set while the stored session could not be checked (offline, server down);
  /// the app stays on the splash screen instead of signing the user out.
  ApiError? get restoreError => _restoreError;

  /// What the sign-in screen says to someone who just deleted their account.
  String? get farewell => _farewell;

  /// Checks the stored session. Finishes no earlier than [hold], which lets the splash play out.
  Future<void> restore({Future<void>? hold}) async {
    if (_restoring) return;
    _restoring = true;
    _restoreError = null;
    notifyListeners();
    try {
      if (await api.tokens.access() != null) {
        final user = SessionUser.fromJson(await api.get('/auth/user/') as Json);
        if (user.userType == requiredType) {
          _user = user;
          _signedIn = true;
        } else {
          await api.logout();
        }
      }
      _ready = true;
    } on ApiError catch (e) {
      if (e.status == 0 || e.status == 429 || e.status >= 500) {
        _restoreError = e;
      } else {
        _ready = true;
      }
    } catch (_) {
      // Unreadable secure storage or an unexpected payload: start signed out.
      _ready = true;
    }
    await hold;
    _restoring = false;
    notifyListeners();
  }

  Future<void> login(String email, String password, {bool restore = false}) async =>
      _accept(await api.login(email, password, restore: restore));

  Future<void> register(Json payload) async => _accept(await api.register({...payload, 'user_type': requiredType}));

  Future<void> _accept(SessionUser user) async {
    if (user.userType != requiredType) {
      await api.logout();
      throw ApiError(403, 'wrong_app', wrongTypeMessage);
    }
    _user = user;
    _signedIn = true;
    _farewell = null;
    notifyListeners();
  }

  /// After a profile edit.
  void update(SessionUser user) {
    _user = user;
    notifyListeners();
  }

  Future<void> logout() async {
    await api.logout();
    _signedIn = false;
    notifyListeners();
  }

  /// The account is switched off, and the server has ended every session of it.
  Future<void> accountDeleted(String farewell) async {
    await api.tokens.clear();
    _signedIn = false;
    _farewell = farewell;
    notifyListeners();
  }

  void _signedOut() {
    if (!_signedIn) return;
    _signedIn = false;
    notifyListeners();
  }
}

/// The signed-in user. Only read inside signed-in screens.
SessionUser currentUser(WidgetRef ref) => ref.watch(sessionProvider).user!;
