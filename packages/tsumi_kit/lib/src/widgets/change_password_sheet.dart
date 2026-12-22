import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../api/api_client.dart';
import 'buttons.dart';
import 'sheets.dart';

const _minLength = 8;

/// Changes the signed-in user's password and confirms it with a toast.
Future<void> showChangePasswordSheet(BuildContext context, {required TsumiApi api}) async {
  final changed = await showTsumiSheet<bool>(context, builder: (_) => _ChangePasswordBody(api: api));
  if ((changed ?? false) && context.mounted) showToast(context, 'Password changed.');
}

class _ChangePasswordBody extends StatefulWidget {
  const _ChangePasswordBody({required this.api});

  final TsumiApi api;

  @override
  State<_ChangePasswordBody> createState() => _ChangePasswordBodyState();
}

class _ChangePasswordBodyState extends State<_ChangePasswordBody> {
  final _current = TextEditingController();
  final _new = TextEditingController();
  final _shown = <TextEditingController>{};
  String? _currentError;
  String? _newError;
  String? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _current.addListener(() => setState(() {}));
    _new.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _current.dispose();
    _new.dispose();
    super.dispose();
  }

  bool get _ready => _current.text.isNotEmpty && _new.text.isNotEmpty;

  Future<void> _submit() async {
    if (!_ready || _busy) return;
    setState(() {
      _currentError = null;
      _error = null;
      _newError = _new.text.length < _minLength ? 'Use at least $_minLength characters.' : null;
    });
    if (_newError != null) return;
    setState(() => _busy = true);
    try {
      await widget.api.post('/auth/change-password/', {
        'current_password': _current.text,
        'new_password': _new.text,
      });
      // Lets the password manager offer to save the new one.
      TextInput.finishAutofillContext();
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (!mounted) return;
      final details = e is ApiError ? e.details : const <Map<String, dynamic>>[];
      String? issues(String field) {
        final found = details.where((d) => d['field'] == field).map((d) => d['issue']).join(' ');
        return found.isEmpty ? null : found;
      }

      setState(() {
        _currentError = issues('current_password');
        _newError = issues('new_password');
        if (_currentError == null && _newError == null) _error = errorMessage(e);
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AutofillGroup(
      // Only a successful change should save the password.
      onDisposeAction: AutofillContextAction.cancel,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const SheetHeader(title: 'Change password'),
          for (final (controller, label, hint, error) in [
            (_current, 'Current password', AutofillHints.password, _currentError),
            (_new, 'New password', AutofillHints.newPassword, _newError),
          ])
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: TextField(
                controller: controller,
                obscureText: !_shown.contains(controller),
                enableSuggestions: false,
                autocorrect: false,
                autofillHints: [hint],
                textInputAction: controller == _new ? TextInputAction.done : TextInputAction.next,
                onSubmitted: controller == _new ? (_) => _submit() : null,
                decoration: InputDecoration(
                  labelText: label,
                  helperText: controller == _new ? 'At least $_minLength characters' : null,
                  errorText: error,
                  errorMaxLines: 4,
                  suffixIcon: IconButton(
                    tooltip: '${_shown.contains(controller) ? 'Hide' : 'Show'} ${label.toLowerCase()}',
                    icon: Icon(_shown.contains(controller) ? Icons.visibility_off_outlined : Icons.visibility_outlined),
                    onPressed: () => setState(() {
                      if (!_shown.remove(controller)) _shown.add(controller);
                    }),
                  ),
                ),
              ),
            ),
          InlineError(_error),
          const SizedBox(height: 8),
          TsumiButton(label: 'Change password', busy: _busy, onPressed: _ready ? _submit : null),
        ],
      ),
    );
  }
}
