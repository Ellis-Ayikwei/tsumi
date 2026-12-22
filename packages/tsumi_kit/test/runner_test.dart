import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tsumi_kit/tsumi_kit.dart';

void main() {
  Widget app(Widget child, {bool still = false}) => MaterialApp(
        home: MediaQuery(data: MediaQueryData(disableAnimations: still), child: Center(child: child)),
      );

  testWidgets('the loader keeps running, and stands still when animations are off', (tester) async {
    await tester.pumpWidget(app(const RunnerLoader(height: 64)));
    await tester.pump(const Duration(seconds: 5));
    expect(tester.hasRunningAnimations, true);

    await tester.pumpWidget(app(const RunnerLoader(height: 64), still: true));
    await tester.pump();
    expect(tester.hasRunningAnimations, false);
  });

  testWidgets('the logo entrance plays once and is skipped when animations are off', (tester) async {
    await tester.pumpWidget(app(const TsumiLogoIntro(height: 40)));
    await tester.pump(const Duration(milliseconds: 600));
    expect(tester.hasRunningAnimations, true);
    await tester.pump(TsumiLogoIntro.duration);
    await tester.pump();
    expect(tester.hasRunningAnimations, false);

    await tester.pumpWidget(app(const TsumiLogoIntro(key: ValueKey('still'), height: 40), still: true));
    await tester.pump();
    expect(tester.hasRunningAnimations, false);
  });
}
