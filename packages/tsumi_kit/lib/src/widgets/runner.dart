import 'dart:math' as math;
import 'dart:ui' show lerpDouble;

import 'package:flutter/material.dart';

import '../theme/tokens.dart';

const _green = Color(0xFF1FA065);

/// Ground covered in one full stride, in logo units.
const runnerStride = 1000.0;

/// Draws the runner that is the i of the logo, in the logo's own units: the ground is y = 0
/// and the standing i starts at x = 0. [run] goes from 1 (running) to 0 (standing as the i),
/// [phase] is the stride, [sway] tips the body forward or back. Same stride as RunnerLoader
/// in packages/ui.
void paintRunner(Canvas canvas, {required Color ink, double phase = 0, double run = 0, double sway = 0}) {
  double mix(double standing, double running) => lerpDouble(standing, running, run)!;
  final bob = (math.cos(phase * 4 * math.pi - .6) * 20 - 62) * run;
  final hip = Offset(206 + sway * .35, -350 + bob);
  final lean = 36 * run + sway;
  final fill = Paint()..color = ink;
  final limb = Paint()
    ..color = ink
    ..style = PaintingStyle.stroke
    ..strokeJoin = StrokeJoin.round
    ..strokeWidth = mix(122.6, 100);

  canvas.save();
  canvas.clipRect(const Rect.fromLTRB(-2000, -2000, 2000, 0));
  for (final offset in const [.5, 0.0]) {
    final step = _foot((phase + offset) % 1);
    final foot = Offset(mix(66, 206 + step.dx), step.dy * run);
    final leg = foot - hip;
    final shin = mix(leg.distance / 2, 232);
    final bend = math.sqrt(math.max(0, shin * shin - leg.distanceSquared / 4));
    final knee = hip + leg / 2 + Offset(leg.dy, -leg.dx) / leg.distance * bend;
    // A planted foot runs past the ground line, where the clip cuts it flat.
    final toe = foot + (foot - knee) / (foot - knee).distance * 60 * math.max(0, 1 + foot.dy / 40);
    canvas.drawPath(Path()..addPolygon([hip, knee, toe], false), limb);
  }
  canvas.restore();

  canvas.drawCircle(hip, limb.strokeWidth / 2, fill); // rounds the joint between legs and body
  final half = mix(66, 52);
  final top = Offset(198 + lean, -496 + bob);
  canvas.drawPath(
    Path()..addPolygon([top, top + const Offset(132, 0), hip + Offset(half, 0), hip - Offset(half, 0)], true),
    fill,
  );
  canvas.drawCircle(Offset(326 + lean * 1.45, -650 + bob * 1.15), 90, Paint()..color = _green);
}

/// Where a foot is over one stride, from the hip. On the ground it moves back exactly as
/// fast as the road, so it never slides.
Offset _foot(double phase) {
  const onGround = .42;
  const reach = runnerStride * onGround / 2;
  if (phase < onGround) return Offset(reach - 2 * reach * phase / onGround - 25, 0);
  final s = (phase - onGround) / (1 - onGround);
  return Offset(
    2 * reach * s * s * (3 - 2 * s) - reach - 25 + math.sin(s * math.pi) * 30,
    -215 * math.sin(math.pi * math.pow(s, .7)),
  );
}

/// The runner, running in place, for real waits such as finding someone for an errand.
/// Decorative: put the words that say what is happening next to it.
class RunnerLoader extends StatefulWidget {
  const RunnerLoader({super.key, required this.height});

  final double height;

  @override
  State<RunnerLoader> createState() => _RunnerLoaderState();
}

class _RunnerLoaderState extends State<RunnerLoader> with SingleTickerProviderStateMixin {
  late final _stride = AnimationController(vsync: this, duration: const Duration(milliseconds: 600), value: .4);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    MediaQuery.disableAnimationsOf(context) ? _stride.stop() : _stride.repeat();
  }

  @override
  void dispose() {
    _stride.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => RepaintBoundary(
        child: CustomPaint(
          size: Size(widget.height * 820 / 900, widget.height),
          painter: _LoaderPainter(_stride, TsumiColors.of(context).foreground),
        ),
      );
}

class _LoaderPainter extends CustomPainter {
  _LoaderPainter(this.stride, this.ink) : super(repaint: stride);

  final Animation<double> stride;
  final Color ink;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.height / 900);
    canvas.translate(200, 840);
    paintRunner(canvas, ink: ink, phase: stride.value, run: 1);
    canvas.clipRect(const Rect.fromLTRB(-200, 0, 620, 60));
    final road = Paint()..color = ink.withValues(alpha: .25);
    for (var x = -200 - (stride.value * runnerStride) % 500; x < 620; x += 500) {
      canvas.drawRect(Rect.fromLTWH(x, 34, 210, 22), road);
    }
  }

  @override
  bool shouldRepaint(_LoaderPainter old) => old.ink != ink;
}
