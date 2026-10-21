import 'package:flutter/material.dart';

/// Telehealth kit theme. Change these tokens to your clinic's brand; the widgets below follow them.
/// They match the web app's tokens (web/src/styles.css).
class KitColors {
  static const bg = Color(0xFFF5F7F6);
  static const surface = Colors.white;
  static const surface2 = Color(0xFFF8FAF9);
  static const ink = Color(0xFF0C1A24);
  static const soft = Color(0xFF374955);
  static const muted = Color(0xFF687A86);
  static const line = Color(0x170C1A24);
  static const lineStrong = Color(0x290C1A24);
  static const accent = Color(0xFF0F766E);
  static const accentStrong = Color(0xFF0B5C56);
  static const accentSoft = Color(0x140F766E);
  static const warn = Color(0xFFB45309);
  static const warnSoft = Color(0x14B45309);
  static const danger = Color(0xFFC2304F);
  static const dangerSoft = Color(0x14C2304F);
  static const ok = Color(0xFF0F7A52);
  static const okSoft = Color(0x170F7A52);
  static const room = Color(0xFF0B141B);
}

ThemeData kitTheme() {
  final base = ThemeData(useMaterial3: true, colorScheme: ColorScheme.fromSeed(seedColor: KitColors.accent, primary: KitColors.accent));
  final text = base.textTheme.apply(bodyColor: KitColors.ink, displayColor: KitColors.ink);
  return base.copyWith(
    scaffoldBackgroundColor: KitColors.bg,
    textTheme: text.copyWith(
      headlineSmall: text.headlineSmall?.copyWith(fontWeight: FontWeight.w700, letterSpacing: -0.4, height: 1.2),
      titleMedium: text.titleMedium?.copyWith(fontWeight: FontWeight.w600, letterSpacing: -0.2),
      bodyMedium: text.bodyMedium?.copyWith(color: KitColors.soft, height: 1.5),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: KitColors.accent,
        foregroundColor: Colors.white,
        disabledBackgroundColor: KitColors.accent.withValues(alpha: 0.35),
        disabledForegroundColor: Colors.white,
        minimumSize: const Size.fromHeight(52),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: KitColors.lineStrong)),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: KitColors.lineStrong)),
      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: KitColors.accent, width: 2)),
    ),
  );
}

/// White rounded surface with a soft shadow.
class KitCard extends StatelessWidget {
  final Widget child;
  final EdgeInsets padding;
  const KitCard({super.key, required this.child, this.padding = const EdgeInsets.all(22)});

  @override
  Widget build(BuildContext context) => Container(
        padding: padding,
        decoration: BoxDecoration(
          color: KitColors.surface,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: KitColors.line),
          boxShadow: const [BoxShadow(color: Color(0x140C1A24), blurRadius: 32, offset: Offset(0, 12), spreadRadius: -18)],
        ),
        child: child,
      );
}

/// Initials in a tinted circle: a stand-in for a photo that never fails to load.
class KitAvatar extends StatelessWidget {
  final String name;
  final double size;
  final bool dark;
  const KitAvatar({super.key, required this.name, this.size = 44, this.dark = false});

  static String initialsOf(String name) {
    final words = name.replaceFirst(RegExp(r'^(dr\.?|mr\.?|mrs\.?|ms\.?)\s+', caseSensitive: false), '').split(RegExp(r'\s+')).where((w) => w.isNotEmpty);
    final initials = words.take(2).map((w) => w[0].toUpperCase()).join();
    return initials.isEmpty ? '?' : initials;
  }

  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: dark ? Colors.white.withValues(alpha: 0.12) : null,
          gradient: dark ? null : const LinearGradient(colors: [Color(0xFFD9EFEC), Color(0xFFBFE3DE)], begin: Alignment.topLeft, end: Alignment.bottomRight),
        ),
        child: Text(initialsOf(name),
            style: TextStyle(fontSize: size * 0.38, fontWeight: FontWeight.w700, color: dark ? Colors.white : KitColors.accentStrong)),
      );
}

/// Progress across the patient's steps.
class KitSteps extends StatelessWidget {
  final List<String> labels;
  final int current;
  const KitSteps({super.key, required this.labels, required this.current});

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Step ${current + 1} of ${labels.length}',
      child: Row(
        children: [
          for (var i = 0; i < labels.length; i++) ...[
            if (i > 0) const SizedBox(width: 8),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                AnimatedContainer(
                  duration: const Duration(milliseconds: 300),
                  height: 4,
                  decoration: BoxDecoration(
                    color: i <= current ? KitColors.accent : const Color(0x170C1A24),
                    borderRadius: BorderRadius.circular(4),
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  '${i < current ? '✓ ' : ''}${labels[i]}',
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w600,
                    color: i < current ? KitColors.accentStrong : (i == current ? KitColors.ink : KitColors.muted),
                  ),
                ),
              ]),
            ),
          ],
        ],
      ),
    );
  }
}

enum NoticeTone { info, ok, warn, danger, neutral }

class KitNotice extends StatelessWidget {
  final IconData icon;
  final String text;
  final NoticeTone tone;
  const KitNotice({super.key, required this.icon, required this.text, this.tone = NoticeTone.info});

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (tone) {
      NoticeTone.info => (KitColors.accentSoft, KitColors.accent),
      NoticeTone.ok => (KitColors.okSoft, KitColors.ok),
      NoticeTone.warn => (KitColors.warnSoft, KitColors.warn),
      NoticeTone.danger => (KitColors.dangerSoft, KitColors.danger),
      NoticeTone.neutral => (KitColors.surface2, KitColors.muted),
    };
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(12), border: Border.all(color: fg.withValues(alpha: 0.2))),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Icon(icon, size: 18, color: fg),
        const SizedBox(width: 12),
        Expanded(child: Text(text, style: TextStyle(fontSize: 14, height: 1.45, color: tone == NoticeTone.danger ? const Color(0xFF7D1A30) : KitColors.soft))),
      ]),
    );
  }
}

/// A selectable option card: one decision, clearly separated choices.
class KitChoice extends StatelessWidget {
  final String title;
  final String description;
  final bool selected;
  final VoidCallback onTap;
  const KitChoice({super.key, required this.title, required this.description, required this.selected, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return Semantics(
      inMutuallyExclusiveGroup: true,
      checked: selected,
      button: true,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 150),
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: selected ? KitColors.accentSoft : Colors.white,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: selected ? KitColors.accent : KitColors.lineStrong, width: 1.5),
          ),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Container(
              width: 20,
              height: 20,
              margin: const EdgeInsets.only(top: 1),
              decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: selected ? KitColors.accent : KitColors.lineStrong, width: 2)),
              alignment: Alignment.center,
              child: selected ? Container(width: 10, height: 10, decoration: const BoxDecoration(shape: BoxShape.circle, color: KitColors.accent)) : null,
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15, color: KitColors.ink)),
                const SizedBox(height: 3),
                Text(description, style: const TextStyle(fontSize: 13.5, height: 1.4, color: KitColors.muted)),
              ]),
            ),
          ]),
        ),
      ),
    );
  }
}

/// A bullet with a small icon, for consent points.
class KitPoint extends StatelessWidget {
  final IconData icon;
  final String text;
  const KitPoint({super.key, required this.icon, required this.text});

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Padding(padding: const EdgeInsets.only(top: 2), child: Icon(icon, size: 17, color: KitColors.accent)),
          const SizedBox(width: 10),
          Expanded(child: Text(text, style: const TextStyle(fontSize: 15, height: 1.5, color: KitColors.soft))),
        ]),
      );
}

/// Two expanding rings around a child, for the waiting room. Static when the platform asks for reduced motion.
class KitPulse extends StatefulWidget {
  final Widget child;
  final double size;
  const KitPulse({super.key, required this.child, this.size = 112});

  @override
  State<KitPulse> createState() => _KitPulseState();
}

class _KitPulseState extends State<KitPulse> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 2400))..repeat();

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final still = MediaQuery.maybeDisableAnimationsOf(context) ?? false;
    return SizedBox(
      width: widget.size,
      height: widget.size,
      child: AnimatedBuilder(
        animation: _c,
        builder: (context, child) => Stack(alignment: Alignment.center, children: [
          if (!still)
            for (final offset in [0.0, 0.5])
              Builder(builder: (context) {
                final t = (_c.value + offset) % 1.0;
                return Opacity(
                  opacity: (1 - t) * 0.55,
                  child: Transform.scale(
                    scale: 0.72 + t * 0.53,
                    child: Container(decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: KitColors.accent, width: 2))),
                  ),
                );
              }),
          child!,
        ]),
        child: widget.child,
      ),
    );
  }
}

/// Round status mark (done, error).
class KitMark extends StatelessWidget {
  final IconData icon;
  final Color color;
  final Color background;
  const KitMark({super.key, required this.icon, required this.color, required this.background});

  @override
  Widget build(BuildContext context) => Container(
        width: 72,
        height: 72,
        decoration: BoxDecoration(shape: BoxShape.circle, color: background),
        child: Icon(icon, size: 34, color: color),
      );
}
