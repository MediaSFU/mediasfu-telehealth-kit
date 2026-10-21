import 'dart:async';

import 'package:flutter/material.dart';

import 'consult_room.dart';
import 'kit_api.dart';
import 'kit_ui.dart';

void main() => runApp(const TelehealthApp());

class TelehealthApp extends StatelessWidget {
  const TelehealthApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Telehealth',
      debugShowCheckedModeBanner: false,
      theme: kitTheme(),
      home: const VisitFlow(),
    );
  }
}

enum _Step { link, consent, waiting, room, done }

/// Patient flow: open link -> consent -> waiting room -> consult. The doctor admits from the clinic desk (web).
class VisitFlow extends StatefulWidget {
  const VisitFlow({super.key});

  @override
  State<VisitFlow> createState() => _VisitFlowState();
}

class _VisitFlowState extends State<VisitFlow> {
  _Step _step = _Step.link;
  KitApi? _api;
  Map<String, dynamic>? _visit;
  Map<String, dynamic>? _template;
  RoomCredentials? _creds;
  String? _error;
  bool _opening = false;
  Timer? _poll;

  @override
  void initState() {
    super.initState();
    // On the web build the visit link is the page address itself.
    final fromUrl = VisitLink.parse(Uri.base.toString());
    if (fromUrl != null) _open(fromUrl);
  }

  @override
  void dispose() {
    _poll?.cancel();
    super.dispose();
  }

  Future<void> _open(VisitLink link) async {
    final api = KitApi(link);
    setState(() { _opening = true; _error = null; });
    try {
      final results = await Future.wait([api.visit(), api.consentTemplate()]);
      final visit = results[0];
      setState(() {
        _api = api;
        _visit = visit;
        _template = results[1];
        _error = null;
        _step = switch (visit['status']) { 'booked' => _Step.consent, 'completed' => _Step.done, _ => _Step.waiting };
      });
      if (_step == _Step.waiting) _startPolling();
    } on KitApiException catch (e) {
      setState(() => _error = e.status == 401 ? 'This visit link has expired. Ask the clinic for a new one.' : e.message);
    } catch (_) {
      setState(() => _error = 'Could not reach the clinic. Check your connection and try again.');
    } finally {
      if (mounted) setState(() => _opening = false);
    }
  }

  void _startPolling() {
    _poll?.cancel();
    Future<void> tick() async {
      try {
        final v = await _api!.visit();
        if (!mounted) return;
        setState(() => _visit = v);
        if (v['status'] == 'in_consult') {
          _poll?.cancel();
          final creds = RoomCredentials.fromJson(await _api!.join());
          if (mounted) setState(() { _creds = creds; _step = _Step.room; });
        } else if (v['status'] == 'completed') {
          _poll?.cancel();
          setState(() => _step = _Step.done);
        }
      } on KitApiException catch (e) {
        if (e.status != 409 && mounted) setState(() => _error = e.message);
      } catch (_) {
        // Network blip on a weak connection: keep waiting, the next tick retries.
      }
    }

    tick();
    _poll = Timer.periodic(const Duration(seconds: 4), (_) => tick());
  }

  @override
  Widget build(BuildContext context) {
    if (_step == _Step.room && _creds != null) {
      return ConsultRoom(
        creds: _creds!,
        doctorName: (_visit?['doctorName'] as String?) ?? '',
        onLeave: () => setState(() => _step = _Step.done),
      );
    }
    final clinic = (_visit?['clinicName'] as String?) ?? 'Telehealth';
    final showFlow = _error == null && (_step == _Step.consent || _step == _Step.waiting) && _visit != null;
    return Scaffold(
      appBar: _KitAppBar(clinic: clinic),
      body: SafeArea(
        top: false,
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 560),
            child: ListView(padding: const EdgeInsets.fromLTRB(16, 20, 16, 40), children: [
              if (showFlow) ...[
                KitSteps(labels: const ['Consent', 'Waiting room'], current: _step == _Step.consent ? 0 : 1),
                const SizedBox(height: 16),
                _VisitCard(visit: _visit!),
                const SizedBox(height: 16),
              ],
              if (_error != null) ...[
                KitCard(
                  child: Column(children: [
                    const KitMark(icon: Icons.error_outline_rounded, color: KitColors.danger, background: KitColors.dangerSoft),
                    const SizedBox(height: 16),
                    Text('We could not open your visit', style: Theme.of(context).textTheme.headlineSmall, textAlign: TextAlign.center),
                    const SizedBox(height: 8),
                    Text(_error!, textAlign: TextAlign.center),
                    if (_step == _Step.link) ...[
                      const SizedBox(height: 16),
                      OutlinedButton(onPressed: () => setState(() => _error = null), child: const Text('Try another link')),
                    ],
                  ]),
                ),
              ] else
                AnimatedSwitcher(
                  duration: const Duration(milliseconds: 250),
                  child: KeyedSubtree(
                    key: ValueKey(_step),
                    child: switch (_step) {
                      _Step.link => _LinkStep(onLink: _open, busy: _opening),
                      _Step.consent => _ConsentStep(
                          visit: _visit!,
                          template: _template!,
                          api: _api!,
                          onDone: (v) {
                            setState(() { _visit = v; _step = _Step.waiting; });
                            _startPolling();
                          },
                        ),
                      _Step.waiting => _WaitingStep(visit: _visit!),
                      _ => _DoneStep(visit: _visit),
                    },
                  ),
                ),
            ]),
          ),
        ),
      ),
    );
  }
}

class _KitAppBar extends StatelessWidget implements PreferredSizeWidget {
  final String clinic;
  const _KitAppBar({required this.clinic});

  @override
  Size get preferredSize => const Size.fromHeight(60);

  @override
  Widget build(BuildContext context) {
    return AppBar(
      toolbarHeight: 60,
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.white,
      elevation: 0,
      shape: const Border(bottom: BorderSide(color: KitColors.line)),
      titleSpacing: 16,
      title: Row(children: [
        Container(
          width: 32,
          height: 32,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(10),
            gradient: const LinearGradient(colors: [KitColors.accent, KitColors.accentStrong], begin: Alignment.topLeft, end: Alignment.bottomRight),
          ),
          child: const Icon(Icons.medical_services_outlined, color: Colors.white, size: 18),
        ),
        const SizedBox(width: 10),
        Expanded(child: Text(clinic, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 17, color: KitColors.ink))),
      ]),
      actions: const [
        Padding(
          padding: EdgeInsets.only(right: 16),
          child: Row(children: [
            Icon(Icons.lock_outline_rounded, size: 15, color: KitColors.muted),
            SizedBox(width: 6),
            Text('Private visit', style: TextStyle(fontSize: 13, color: KitColors.muted)),
          ]),
        ),
      ],
    );
  }
}

class _VisitCard extends StatelessWidget {
  final Map<String, dynamic> visit;
  const _VisitCard({required this.visit});

  @override
  Widget build(BuildContext context) {
    final doctor = '${visit['doctorName'] ?? ''}';
    final audioOnly = visit['audioOnly'] == true;
    final patient = visit['patientName'] as String?;
    return KitCard(
      padding: const EdgeInsets.all(16),
      child: Row(children: [
        KitAvatar(name: doctor, size: 46),
        const SizedBox(width: 14),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${audioOnly ? 'Audio' : 'Video'} visit with $doctor', style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15.5, color: KitColors.ink)),
            const SizedBox(height: 2),
            Text('${visit['clinicName'] ?? ''}${patient != null && patient.isNotEmpty ? ' · for $patient' : ''}',
                style: const TextStyle(fontSize: 13.5, color: KitColors.muted)),
          ]),
        ),
      ]),
    );
  }
}

class _LinkStep extends StatefulWidget {
  final void Function(VisitLink) onLink;
  final bool busy;
  const _LinkStep({required this.onLink, required this.busy});

  @override
  State<_LinkStep> createState() => _LinkStepState();
}

class _LinkStepState extends State<_LinkStep> {
  final _controller = TextEditingController();
  String? _hint;

  void _submit() {
    final link = VisitLink.parse(_controller.text);
    if (link == null) {
      setState(() => _hint = 'That does not look like a visit link. It ends with #t= followed by a long code.');
    } else {
      setState(() => _hint = null);
      widget.onLink(link);
    }
  }

  @override
  Widget build(BuildContext context) {
    return KitCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('Open your visit', style: Theme.of(context).textTheme.headlineSmall),
        const SizedBox(height: 8),
        const Text('Paste the visit link the clinic sent you by SMS, WhatsApp or email.'),
        const SizedBox(height: 16),
        TextField(
          controller: _controller,
          onSubmitted: (_) => _submit(),
          decoration: const InputDecoration(labelText: 'Visit link', prefixIcon: Icon(Icons.link_rounded)),
        ),
        if (_hint != null) ...[
          const SizedBox(height: 12),
          KitNotice(icon: Icons.info_outline_rounded, text: _hint!, tone: NoticeTone.warn),
        ],
        const SizedBox(height: 16),
        FilledButton(
          onPressed: widget.busy ? null : _submit,
          child: Text(widget.busy ? 'Opening…' : 'Continue'),
        ),
        const SizedBox(height: 14),
        const KitNotice(icon: Icons.lock_outline_rounded, text: 'The link is personal to you. Nobody else can open your visit with it.', tone: NoticeTone.neutral),
      ]),
    );
  }
}

class _ConsentStep extends StatefulWidget {
  final Map<String, dynamic> visit;
  final Map<String, dynamic> template;
  final KitApi api;
  final void Function(Map<String, dynamic>) onDone;
  const _ConsentStep({required this.visit, required this.template, required this.api, required this.onDone});

  @override
  State<_ConsentStep> createState() => _ConsentStepState();
}

class _ConsentStepState extends State<_ConsentStep> {
  bool _consult = false;
  bool _helper = false;
  bool? _recording;
  final _givenBy = TextEditingController();
  final _relationship = TextEditingController();
  String? _error;
  bool _busy = false;

  Future<void> _submit() async {
    setState(() { _busy = true; _error = null; });
    try {
      final v = await widget.api.consent({
        'consult': true,
        'recording': _recording == true,
        'version': widget.template['version'],
        'givenBy': _helper ? _givenBy.text : '',
        'relationship': _helper ? _relationship.text : 'self',
      });
      widget.onDone(v);
    } on KitApiException catch (e) {
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  List<Widget> _points(List<dynamic> points, IconData icon) {
    final values = {'doctorName': '${widget.visit['doctorName']}', 'clinicName': '${widget.visit['clinicName']}'};
    return points.map((p) => KitPoint(icon: icon, text: fill('$p', values))).toList();
  }

  @override
  Widget build(BuildContext context) {
    final consult = widget.template['consult'] as Map<String, dynamic>;
    final recording = widget.template['recording'] as Map<String, dynamic>;
    final ready = _consult && _recording != null && !_busy && (!_helper || _givenBy.text.trim().isNotEmpty);
    final text = Theme.of(context).textTheme;
    final missing = !_consult
        ? 'Agree to the video consultation to continue.'
        : _recording == null
            ? 'Choose whether the visit may be recorded.'
            : 'Add your name to continue.';
    return KitCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('Before you join', style: text.headlineSmall),
        const SizedBox(height: 6),
        const Text('Two quick choices. Your answers are saved with the time you make them.'),
        const SizedBox(height: 20),
        Text(consult['title'] as String, style: text.titleMedium),
        const SizedBox(height: 12),
        ..._points(consult['points'] as List<dynamic>, Icons.check_rounded),
        const SizedBox(height: 4),
        _CheckTile(
          value: _consult,
          onChanged: (v) => setState(() => _consult = v),
          child: Text(consult['agree'] as String, style: const TextStyle(fontWeight: FontWeight.w600, color: KitColors.ink)),
        ),
        const SizedBox(height: 10),
        Container(
          decoration: BoxDecoration(borderRadius: BorderRadius.circular(12), border: Border.all(color: KitColors.lineStrong)),
          child: SwitchListTile.adaptive(
            value: _helper,
            onChanged: (v) => setState(() => _helper = v),
            activeTrackColor: KitColors.accent,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            title: const Text('I am answering for the patient', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 15, color: KitColors.ink)),
            subtitle: const Text('Family member, caregiver or guardian', style: TextStyle(fontSize: 13, color: KitColors.muted)),
          ),
        ),
        if (_helper) ...[
          const SizedBox(height: 12),
          TextField(controller: _givenBy, onChanged: (_) => setState(() {}), decoration: const InputDecoration(labelText: 'Your name')),
          const SizedBox(height: 10),
          TextField(controller: _relationship, decoration: const InputDecoration(labelText: 'Relationship to the patient', hintText: 'e.g. daughter')),
        ],
        const Padding(padding: EdgeInsets.symmetric(vertical: 20), child: Divider(height: 1, color: KitColors.line)),
        Text(recording['title'] as String, style: text.titleMedium),
        const SizedBox(height: 12),
        ..._points(recording['points'] as List<dynamic>, Icons.shield_outlined),
        const SizedBox(height: 4),
        KitChoice(
          title: recording['agree'] as String,
          description: 'The doctor gets a drafted note to check, so they can focus on you.',
          selected: _recording == true,
          onTap: () => setState(() => _recording = true),
        ),
        const SizedBox(height: 10),
        KitChoice(
          title: recording['decline'] as String,
          description: 'Nothing is recorded. The doctor writes the note themselves.',
          selected: _recording == false,
          onTap: () => setState(() => _recording = false),
        ),
        if (_error != null) ...[
          const SizedBox(height: 14),
          KitNotice(icon: Icons.error_outline_rounded, text: _error!, tone: NoticeTone.danger),
        ],
        const SizedBox(height: 20),
        FilledButton(
          onPressed: ready ? _submit : null,
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            Text(_busy ? 'Saving…' : 'Join the waiting room'),
            if (!_busy) ...[const SizedBox(width: 8), const Icon(Icons.arrow_forward_rounded, size: 18)],
          ]),
        ),
        if (!ready && !_busy) ...[
          const SizedBox(height: 10),
          Text(missing, textAlign: TextAlign.center, style: const TextStyle(fontSize: 13, color: KitColors.muted)),
        ],
        const SizedBox(height: 10),
        Row(mainAxisAlignment: MainAxisAlignment.center, children: [
          const Icon(Icons.lock_outline_rounded, size: 13, color: KitColors.muted),
          const SizedBox(width: 6),
          Text('Consent version ${widget.template['version']}', style: const TextStyle(fontSize: 12.5, color: KitColors.muted)),
        ]),
      ]),
    );
  }
}

class _CheckTile extends StatelessWidget {
  final bool value;
  final ValueChanged<bool> onChanged;
  final Widget child;
  const _CheckTile({required this.value, required this.onChanged, required this.child});

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: () => onChanged(!value),
      borderRadius: BorderRadius.circular(12),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 150),
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
        decoration: BoxDecoration(
          color: value ? KitColors.accentSoft : Colors.white,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: value ? KitColors.accent : KitColors.lineStrong),
        ),
        child: Row(children: [
          Checkbox(value: value, onChanged: (v) => onChanged(v ?? false), activeColor: KitColors.accent),
          Expanded(child: child),
        ]),
      ),
    );
  }
}

class _WaitingStep extends StatelessWidget {
  final Map<String, dynamic> visit;
  const _WaitingStep({required this.visit});

  @override
  Widget build(BuildContext context) {
    final position = (visit['queuePosition'] as num?)?.toInt() ?? 1;
    final ahead = position - 1;
    final doctor = '${visit['doctorName'] ?? ''}';
    return KitCard(
      child: Column(children: [
        const SizedBox(height: 8),
        KitPulse(child: KitAvatar(name: doctor, size: 84)),
        const SizedBox(height: 18),
        Semantics(
          liveRegion: true,
          child: Column(children: [
            Text(ahead > 0 ? 'You are in the waiting room' : 'You are next',
                style: Theme.of(context).textTheme.headlineSmall, textAlign: TextAlign.center),
            const SizedBox(height: 6),
            Text(
              ahead > 0
                  ? '$ahead ${ahead == 1 ? 'patient is' : 'patients are'} ahead of you. $doctor will let you in soon.'
                  : '$doctor will let you in shortly.',
              textAlign: TextAlign.center,
            ),
          ]),
        ),
        const SizedBox(height: 20),
        const _Tip(icon: Icons.wb_sunny_outlined, text: 'Sit facing a window or a lamp, so the doctor can see you clearly.'),
        const SizedBox(height: 8),
        const _Tip(icon: Icons.headphones_outlined, text: 'A quiet room, or earphones, helps you both hear well.'),
        const SizedBox(height: 8),
        const _Tip(icon: Icons.description_outlined, text: 'Keep your medicines and any reports close by.'),
        const SizedBox(height: 16),
        Row(mainAxisAlignment: MainAxisAlignment.center, children: [
          Container(width: 8, height: 8, decoration: const BoxDecoration(shape: BoxShape.circle, color: KitColors.ok)),
          const SizedBox(width: 8),
          const Flexible(
            child: Text('Keep this screen open. It moves into the consultation by itself.',
                textAlign: TextAlign.center, style: TextStyle(fontSize: 12.5, color: KitColors.muted)),
          ),
        ]),
      ]),
    );
  }
}

class _Tip extends StatelessWidget {
  final IconData icon;
  final String text;
  const _Tip({required this.icon, required this.text});

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: KitColors.surface2, borderRadius: BorderRadius.circular(14), border: Border.all(color: KitColors.line)),
        child: Row(children: [
          Icon(icon, size: 19, color: KitColors.accent),
          const SizedBox(width: 12),
          Expanded(child: Text(text, style: const TextStyle(fontSize: 13.5, height: 1.4, color: KitColors.soft))),
        ]),
      );
}

class _DoneStep extends StatelessWidget {
  final Map<String, dynamic>? visit;
  const _DoneStep({this.visit});

  @override
  Widget build(BuildContext context) {
    final clinic = visit?['clinicName'] as String? ?? 'The clinic';
    final doctor = visit?['doctorName'] as String? ?? 'the doctor';
    return KitCard(
      child: Column(children: [
        const SizedBox(height: 8),
        const KitMark(icon: Icons.check_rounded, color: KitColors.ok, background: KitColors.okSoft),
        const SizedBox(height: 16),
        Text('Your visit has ended', style: Theme.of(context).textTheme.headlineSmall),
        const SizedBox(height: 8),
        Text('Thank you. $clinic will share your notes and any prescription once $doctor has signed them.', textAlign: TextAlign.center),
        const SizedBox(height: 8),
        const Text('You can close this screen.', style: TextStyle(fontSize: 13, color: KitColors.muted)),
      ]),
    );
  }
}
