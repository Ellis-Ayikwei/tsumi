import 'package:flutter/material.dart';

import '../launch.dart';
import '../theme/tokens.dart';

/// Grey text that can hold links to the public site, see [siteLink].
class QuietText extends StatelessWidget {
  const QuietText(this.children, {super.key, this.textAlign});

  final List<InlineSpan> children;
  final TextAlign? textAlign;

  @override
  Widget build(BuildContext context) {
    return DefaultTextStyle.merge(
      style: TextStyle(color: TsumiColors.of(context).mutedForeground),
      child: Text.rich(TextSpan(children: children), textAlign: textAlign),
    );
  }
}

/// A page of the public site as a link inside a [QuietText].
InlineSpan siteLink(String label, String page) => WidgetSpan(
      alignment: PlaceholderAlignment.baseline,
      baseline: TextBaseline.alphabetic,
      child: Semantics(
        link: true,
        child: GestureDetector(
          onTap: () => openSitePage(page),
          child: Text(label, style: const TextStyle(fontWeight: FontWeight.w600, decoration: TextDecoration.underline)),
        ),
      ),
    );
