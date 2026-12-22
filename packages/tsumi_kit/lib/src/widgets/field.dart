import 'package:flutter/material.dart';

import '../theme/tokens.dart';

/// Text field with its label above a flat grey box. Look comes from the theme.
class TsumiField extends StatelessWidget {
  const TsumiField({
    super.key,
    required this.controller,
    required this.label,
    this.hint,
    this.helper,
    this.error,
    this.prefix,
    this.suffix,
    this.minLines,
    this.maxLines = 1,
    this.maxLength,
    this.focusNode,
    this.keyboardType,
    this.textInputAction,
    this.textCapitalization = TextCapitalization.none,
    this.autofillHints,
    this.obscure = false,
    this.validator,
    this.onSubmitted,
  });

  final TextEditingController controller;
  final String label;
  final String? hint;
  final String? helper;
  final String? error;
  final Widget? prefix;
  final Widget? suffix;
  final int? minLines;
  final int maxLines;
  final int? maxLength;
  final FocusNode? focusNode;
  final TextInputType? keyboardType;
  final TextInputAction? textInputAction;
  final TextCapitalization textCapitalization;
  final Iterable<String>? autofillHints;
  final bool obscure;
  final FormFieldValidator<String>? validator;
  final ValueChanged<String>? onSubmitted;

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // The field below announces the label itself.
        ExcludeSemantics(child: Text(label, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600))),
        const SizedBox(height: 6),
        Semantics(
          label: label,
          child: TextFormField(
            controller: controller,
            focusNode: focusNode,
            minLines: minLines,
            maxLines: maxLines,
            maxLength: maxLength,
            keyboardType: keyboardType,
            textInputAction: textInputAction,
            textCapitalization: textCapitalization,
            autofillHints: autofillHints,
            obscureText: obscure,
            enableSuggestions: !obscure,
            autocorrect: !obscure,
            validator: validator,
            onFieldSubmitted: onSubmitted,
            decoration: InputDecoration(
              hintText: hint,
              helperText: helper,
              errorText: error,
              errorMaxLines: 4,
              counterText: '',
              prefixIcon: prefix,
              suffixIcon: suffix,
            ),
          ),
        ),
      ],
    );
  }
}

/// Circle for a pickup, square for a drop-off.
class StopMark extends StatelessWidget {
  const StopMark({super.key, required this.isPickup});

  static const double size = 12;

  final bool isPickup;

  @override
  Widget build(BuildContext context) {
    final c = TsumiColors.of(context);
    BoxDecoration shape(Color color) => BoxDecoration(
          color: color,
          shape: isPickup ? BoxShape.circle : BoxShape.rectangle,
          borderRadius: isPickup ? null : BorderRadius.circular(2),
        );
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: shape(c.foreground),
      child: Container(width: 4, height: 4, decoration: shape(c.background)),
    );
  }
}

/// One stop of a route, joined by a line to the stops before and after. Rows must
/// touch, so spacing goes inside [child]. [center] is where the mark sits from the top.
class StopRow extends StatelessWidget {
  const StopRow({
    super.key,
    required this.isPickup,
    required this.first,
    required this.last,
    required this.center,
    required this.child,
  });

  final bool isPickup;
  final bool first;
  final bool last;
  final double center;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final line = ColoredBox(color: TsumiColors.of(context).foreground.withAlpha(64));
    final y = MediaQuery.textScalerOf(context).scale(center);
    const x = StopMark.size / 2 - 1;
    return Stack(
      children: [
        if (!first) Positioned(left: x, top: 0, width: 2, height: y, child: line),
        if (!last) Positioned(left: x, top: y, width: 2, bottom: 0, child: line),
        Positioned(left: 0, top: y - StopMark.size / 2, child: StopMark(isPickup: isPickup)),
        Padding(padding: const EdgeInsets.only(left: StopMark.size + 12), child: child),
      ],
    );
  }
}
