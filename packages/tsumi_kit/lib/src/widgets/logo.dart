import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../theme/tokens.dart';
import 'runner.dart';

/// The Tsumi wordmark: the name in Space Grotesk Bold with the i drawn as a runner
/// standing ready. Same outline as Logo in packages/ui.
class TsumiLogo extends StatelessWidget {
  const TsumiLogo({super.key, required this.height});

  final double height;

  @override
  Widget build(BuildContext context) => _Wordmark(height: height, time: const AlwaysStoppedAnimation(1));
}

/// The wordmark's entrance, played once: the runner sprints in, the letters rise behind,
/// and the runner stops and stands as the i. Shows the finished logo when animations are off.
class TsumiLogoIntro extends StatefulWidget {
  const TsumiLogoIntro({super.key, required this.height});

  static const duration = Duration(milliseconds: 1200);

  final double height;

  @override
  State<TsumiLogoIntro> createState() => _TsumiLogoIntroState();
}

class _TsumiLogoIntroState extends State<TsumiLogoIntro> with SingleTickerProviderStateMixin {
  late final _time = AnimationController(vsync: this, duration: TsumiLogoIntro.duration);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.disableAnimationsOf(context)) {
      _time.value = 1;
    } else if (!_time.isCompleted) {
      _time.forward();
    }
  }

  @override
  void dispose() {
    _time.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => RepaintBoundary(child: _Wordmark(height: widget.height, time: _time));
}

class _Wordmark extends StatelessWidget {
  const _Wordmark({required this.height, required this.time});

  final double height;
  final Animation<double> time;

  @override
  Widget build(BuildContext context) => Semantics(
        label: 'Tsumi',
        image: true,
        child: CustomPaint(
          size: Size(height * 2972 / 754, height),
          painter: _LogoPainter(time, TsumiColors.of(context).foreground),
        ),
      );
}

// The letters T, s, u and m as absolute M, L, H, V, Q and Z commands, in font units with y up as negative.
final List<Path> _letters = [
  'M228 0V-580H24V-700H612L564 -580H360V0Z',
  'M850 14Q753 14 691 -28Q629 -70 616 -148L732 -178Q739 -143 755.5 -123Q772 -103 796.5 -94.5'
  'Q821 -86 850 -86Q894 -86 915 -101.5Q936 -117 936 -140Q936 -163 916 -175.5Q896 -188 852 -196L824 -201'
  'Q772 -211 729 -228.5Q686 -246 660 -277Q634 -308 634 -357Q634 -431 688 -470.5Q742 -510 830 -510'
  'Q913 -510 968 -473Q1023 -436 1040 -376L923 -340Q915 -378 890.5 -394Q866 -410 830 -410'
  'Q794 -410 775 -397.5Q756 -385 756 -363Q756 -339 776 -327.5Q796 -316 830 -310L858 -305'
  'Q914 -295 959.5 -278.5Q1005 -262 1031.5 -231.5Q1058 -201 1058 -149Q1058 -71 1001.5 -28.5'
  'Q945 14 850 14Z',
  'M1343 8Q1285 8 1241.5 -18.5Q1198 -45 1174 -92Q1150 -139 1150 -200V-496H1276V-210'
  'Q1276 -154 1303.5 -126Q1331 -98 1382 -98Q1440 -98 1472 -136.5Q1504 -175 1504 -244V-496H1630V0H1506'
  'V-65H1488Q1476 -40 1443 -16Q1410 8 1343 8Z',
  'M1756 0V-496H1880V-442H1898Q1911 -467 1941 -485.5Q1971 -504 2020 -504Q2073 -504 2105 -483.5'
  'Q2137 -463 2154 -430H2172Q2189 -462 2220 -483Q2251 -504 2308 -504Q2354 -504 2391.5 -484.5'
  'Q2429 -465 2451.5 -425.5Q2474 -386 2474 -326V0H2348V-317Q2348 -358 2327 -378.5Q2306 -399 2268 -399'
  'Q2225 -399 2201.5 -371.5Q2178 -344 2178 -293V0H2052V-317Q2052 -358 2031 -378.5Q2010 -399 1972 -399'
  'Q1929 -399 1905.5 -371.5Q1882 -344 1882 -293V0Z',
].map(_parse).toList();

Path _parse(String data) {
  final path = Path();
  var x = 0.0, y = 0.0;
  for (final match in RegExp(r'([MLHVQZ])([^A-Z]*)').allMatches(data)) {
    final n = RegExp(r'-?[\d.]+').allMatches(match[2]!).map((m) => double.parse(m[0]!)).toList();
    switch (match[1]) {
      case 'M':
        for (var i = 0; i < n.length; i += 2) {
          i == 0 ? path.moveTo(x = n[i], y = n[i + 1]) : path.lineTo(x = n[i], y = n[i + 1]);
        }
      case 'L':
        for (var i = 0; i < n.length; i += 2) {
          path.lineTo(x = n[i], y = n[i + 1]);
        }
      case 'H':
        path.lineTo(x = n.last, y);
      case 'V':
        path.lineTo(x, y = n.last);
      case 'Q':
        for (var i = 0; i < n.length; i += 4) {
          path.quadraticBezierTo(n[i], n[i + 1], x = n[i + 2], y = n[i + 3]);
        }
      case 'Z':
        path.close();
    }
  }
  return path;
}

class _LogoPainter extends CustomPainter {
  _LogoPainter(this.time, this.color) : super(repaint: time);

  final Animation<double> time;
  final Color color;

  // Seconds into the entrance: when the runner stops, and when each letter starts to rise.
  static const _stop = .72;
  static const _rises = [.3, .4, .53, .7];

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.height / 754);
    canvas.translate(-24, 740);
    final t = time.value * TsumiLogoIntro.duration.inMilliseconds / 1000;
    final ink = Paint()..color = color;

    canvas.save();
    if (time.value < 1) canvas.clipRect(const Rect.fromLTRB(-600, -1200, 3600, 14));
    for (final (i, letter) in _letters.indexed) {
      final p = ((t - _rises[i]) / .32).clamp(0.0, 1.0);
      if (p == 0) continue;
      canvas.save();
      canvas.translate(0, (1 - Curves.easeOutBack.transform(p)) * 760);
      canvas.skew(-(1 - Curves.easeInOut.transform(p)) * .42, 0);
      canvas.drawPath(letter, ink);
      canvas.restore();
    }
    canvas.restore();

    // Full speed for most of the way, then a short brake.
    const brakeAt = .7, speed = 2 / (1 + brakeAt);
    final p = (t / _stop).clamp(0.0, 1.0);
    final travelled = p < brakeAt
        ? speed * p
        : speed * brakeAt + speed * (1 - brakeAt) / 2 * (1 - math.pow(1 - (p - brakeAt) / (1 - brakeAt), 2));
    final x = -3400 * (1 - travelled);
    final since = t - _stop;
    final settle = since <= 0 || time.value == 1 ? 0.0 : math.exp(-9 * since) * math.sin(15 * since) * 110;
    final brake = -math.sin(math.pi * ((since + .2) / .22).clamp(0.0, 1.0)) * 70;
    final fade = (t / .12).clamp(0.0, 1.0);

    canvas.translate(2580 + x, 0);
    if (fade < 1) canvas.saveLayer(null, Paint()..color = Color.fromRGBO(0, 0, 0, fade));
    paintRunner(
      canvas,
      ink: color,
      phase: (x / runnerStride + .13) % 1,
      run: 1 - Curves.easeInOut.transform(((since + .14) / .18).clamp(0.0, 1.0)),
      sway: brake + settle,
    );
    if (fade < 1) canvas.restore();
  }

  @override
  bool shouldRepaint(_LogoPainter old) => old.color != color || old.time != time;
}
