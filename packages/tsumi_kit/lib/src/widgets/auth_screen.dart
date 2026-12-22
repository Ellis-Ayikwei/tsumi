import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../session.dart';
import '../theme/tokens.dart';
import 'buttons.dart';
import 'field.dart';
import 'logo.dart';
import 'sheets.dart';

/// Sign in / create account, shared by both apps.
class AuthScreen extends ConsumerStatefulWidget {
  const AuthScreen({super.key, required this.signup, required this.heading, required this.tagline, this.phoneRequired = false});

  final bool signup;
  final String heading;
  final String tagline;
  final bool phoneRequired;

  @override
  ConsumerState<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends ConsumerState<AuthScreen> {
  final _form = GlobalKey<FormState>();
  final _first = TextEditingController();
  final _last = TextEditingController();
  final _email = TextEditingController();
  final _phone = TextEditingController();
  final _password = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    for (final c in [_first, _last, _email, _phone, _password]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    final session = ref.read(sessionProvider);
    try {
      if (widget.signup) {
        await session.register({
          'first_name': _first.text.trim(),
          'last_name': _last.text.trim(),
          'email': _email.text.trim(),
          if (_phone.text.trim().isNotEmpty) 'phone_number': _phone.text.trim(),
          'password': _password.text,
        });
      } else {
        await session.login(_email.text.trim(), _password.text);
      }
      // The router redirect takes over once the session changes.
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String? _required(String? v) => (v == null || v.trim().isEmpty) ? 'Required' : null;

  @override
  Widget build(BuildContext context) {
    final c = TsumiColors.of(context);
    final text = Theme.of(context).textTheme;
    return Scaffold(
      body: SafeArea(
        child: Form(
          key: _form,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(24, 48, 24, 24),
            children: [
              const Align(
                alignment: Alignment.centerLeft,
                child: TsumiLogo(height: 28),
              ),
              const SizedBox(height: 32),
              Text(widget.heading, style: text.displaySmall?.copyWith(fontWeight: FontWeight.w700, letterSpacing: -1)),
              const SizedBox(height: 8),
              Text(widget.tagline, style: TextStyle(color: c.mutedForeground, fontSize: 16)),
              const SizedBox(height: 32),
              if (widget.signup) ...[
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: TsumiField(
                        controller: _first,
                        textCapitalization: TextCapitalization.words,
                        autofillHints: const [AutofillHints.givenName],
                        label: 'First name',
                        validator: _required,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: TsumiField(
                        controller: _last,
                        textCapitalization: TextCapitalization.words,
                        autofillHints: const [AutofillHints.familyName],
                        label: 'Last name',
                        validator: _required,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
              ],
              TsumiField(
                controller: _email,
                keyboardType: TextInputType.emailAddress,
                autofillHints: const [AutofillHints.email],
                label: 'Email',
                validator: _required,
              ),
              if (widget.signup) ...[
                const SizedBox(height: 14),
                TsumiField(
                  controller: _phone,
                  keyboardType: TextInputType.phone,
                  autofillHints: const [AutofillHints.telephoneNumber],
                  label: widget.phoneRequired ? 'Phone' : 'Phone (optional)',
                  hint: '024 123 4567',
                  validator: widget.phoneRequired ? _required : null,
                ),
              ],
              const SizedBox(height: 14),
              TsumiField(
                controller: _password,
                obscure: true,
                autofillHints: [widget.signup ? AutofillHints.newPassword : AutofillHints.password],
                label: 'Password',
                validator: (v) {
                  if (v == null || v.isEmpty) return 'Required';
                  if (widget.signup && v.length < 8) return 'Use at least 8 characters';
                  return null;
                },
                onSubmitted: (_) => _submit(),
              ),
              InlineError(_error),
              const SizedBox(height: 24),
              TsumiButton(label: widget.signup ? 'Create account' : 'Sign in', busy: _busy, onPressed: _submit),
              const SizedBox(height: 12),
              TextButton(
                onPressed: () => context.go(widget.signup ? '/login' : '/signup'),
                child: Text(widget.signup ? 'Have an account? Sign in' : 'New here? Create an account'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
