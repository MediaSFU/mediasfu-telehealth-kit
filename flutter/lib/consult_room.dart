import 'package:flutter/material.dart';
import 'package:mediasfu_sdk/mediasfu_sdk.dart';

import 'kit_ui.dart';

/// Room credentials handed out by the kit server after the doctor admits the patient.
class RoomCredentials {
  final String roomName;
  final String secret;
  final String link;
  final String userName;
  final bool recordingConsent;
  final bool audioOnly;

  RoomCredentials.fromJson(Map<String, dynamic> json)
      : roomName = json['roomName'] as String,
        secret = json['secret'] as String,
        link = json['link'] as String,
        userName = json['userName'] as String,
        recordingConsent = json['recordingConsent'] == true,
        audioOnly = json['audioOnly'] == true;
}

/// Connects straight into the room with the server-issued credentials, replacing the SDK's pre-join form.
class _AutoConnect extends StatefulWidget {
  final PreJoinPageOptions options;
  final RoomCredentials creds;

  /// How often this visit has tried already. MediaSFU turns the patient away until the doctor's own page is in the room.
  final ValueNotifier<int> tries;
  const _AutoConnect({required this.options, required this.creds, required this.tries});

  @override
  State<_AutoConnect> createState() => _AutoConnectState();
}

class _AutoConnectState extends State<_AutoConnect> {
  @override
  void initState() {
    super.initState();
    final early = widget.tries.value > 0;
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      if (early) await Future<void>.delayed(const Duration(seconds: 4));
      if (!mounted) return;
      widget.tries.value += 1;
      checkLimitsAndMakeRequest(
        apiUserName: widget.creds.roomName,
        apiToken: widget.creds.secret,
        link: widget.creds.link,
        userName: widget.creds.userName,
        parameters: widget.options.parameters,
      );
    });
  }

  @override
  Widget build(BuildContext context) => const ColoredBox(
        color: KitColors.room,
        child: Center(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            SizedBox(width: 30, height: 30, child: CircularProgressIndicator(strokeWidth: 3, color: Color(0xFF5FD0C2))),
            SizedBox(height: 14),
            Text('Connecting to the consult room…', style: TextStyle(color: Color(0xFFA9BAC4))),
          ]),
        ),
      );
}

enum _Rec { off, on, paused }

class ConsultRoom extends StatefulWidget {
  final RoomCredentials creds;
  final String doctorName;
  final VoidCallback onLeave;
  const ConsultRoom({super.key, required this.creds, this.doctorName = '', required this.onLeave});

  @override
  State<ConsultRoom> createState() => _ConsultRoomState();
}

class _ConsultRoomState extends State<ConsultRoom> {
  _Rec _rec = _Rec.off;
  final _tries = ValueNotifier<int>(0);
  ModernMediasfuGenericOptions? _options;

  // The SDK lays out (and places its control bar) from the screen size and reads the container fractions once,
  // so the options are created on the first layout pass, when the stage's real share of the screen is known.
  ModernMediasfuGenericOptions _optionsFor(BoxConstraints stage, Size screen) {
    return _options ??= ModernMediasfuGenericOptions(
      containerStyle: ContainerStyleOptions(
        widthFraction: (stage.maxWidth / screen.width).clamp(0.1, 1.0),
        heightFraction: (stage.maxHeight / screen.height).clamp(0.1, 1.0),
      ),
      // Not a key: the SDK opens the room page only when this is filled. The real key stays on the kit server.
      credentials: Credentials(apiUserName: 'server', apiKey: 'server'),
      preJoinPageWidget: ({PreJoinPageOptions? options}) => _AutoConnect(options: options!, creds: widget.creds, tries: _tries),
      updateSourceParameters: _onParameters,
      uiOverrides: MediasfuUICustomOverrides(
        recordingModal: ComponentOverride<RecordingModalOptions>(
          render: (context, options, defaultBuilder) => widget.creds.recordingConsent
              ? defaultBuilder(context, options)
              : _RecordingDeclined(options: options),
        ),
      ),
    );
  }

  // The SDK pushes its state while it builds, so the banner update waits for the next frame.
  void _onParameters(MediasfuParameters? p) {
    if (p == null) return;
    final next = p.recordStarted && !p.recordStopped ? (p.recordPaused ? _Rec.paused : _Rec.on) : _Rec.off;
    if (next == _rec) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) setState(() => _rec = next);
    });
  }

  @override
  Widget build(BuildContext context) {
    final (recLabel, recBg, recFg, recDot) = switch (_rec) {
      _Rec.on => ('Recording', const Color(0x2EE13C5A), const Color(0xFFFFB3C1), const Color(0xFFFF4D6D)),
      _Rec.paused => ('Recording paused', const Color(0x29F59E0B), const Color(0xFFFCD38B), const Color(0xFFF59E0B)),
      _Rec.off => (
          widget.creds.recordingConsent ? 'Not recording' : 'Not recording · declined',
          const Color(0x14FFFFFF),
          const Color(0xFFC6D4DC),
          const Color(0xFF8FA3AE)
        ),
    };
    return Scaffold(
      backgroundColor: KitColors.room,
      body: SafeArea(
        child: Column(
          children: [
            Container(
              padding: const EdgeInsets.fromLTRB(12, 8, 8, 8),
              decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Color(0x0FFFFFFF)))),
              child: Row(children: [
                if (widget.doctorName.isNotEmpty) ...[
                  Flexible(
                    child: _Pill(
                      background: const Color(0x14FFFFFF),
                      child: Row(mainAxisSize: MainAxisSize.min, children: [
                        KitAvatar(name: widget.doctorName, size: 22, dark: true),
                        const SizedBox(width: 6),
                        Flexible(child: Text(widget.doctorName, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Color(0xFFC6D4DC), fontSize: 13))),
                      ]),
                    ),
                  ),
                  const SizedBox(width: 8),
                ],
                Semantics(
                  liveRegion: true,
                  child: _Pill(
                    background: recBg,
                    child: Row(mainAxisSize: MainAxisSize.min, children: [
                      Container(width: 8, height: 8, decoration: BoxDecoration(shape: BoxShape.circle, color: recDot)),
                      const SizedBox(width: 8),
                      Text(recLabel, style: TextStyle(color: recFg, fontSize: 13, fontWeight: FontWeight.w600)),
                    ]),
                  ),
                ),
                if (widget.creds.audioOnly) ...[
                  const SizedBox(width: 8),
                  const Tooltip(
                    message: 'Keep your camera off to save data. Tap the microphone to talk.',
                    child: _Pill(
                      background: Color(0x14FFFFFF),
                      child: Row(mainAxisSize: MainAxisSize.min, children: [
                        Icon(Icons.headphones_outlined, size: 14, color: Color(0xFFC6D4DC)),
                        SizedBox(width: 6),
                        Text('Audio only', style: TextStyle(color: Color(0xFFC6D4DC), fontSize: 13)),
                      ]),
                    ),
                  ),
                ],
                const Spacer(),
                TextButton.icon(
                  onPressed: widget.onLeave,
                  style: TextButton.styleFrom(
                    foregroundColor: Colors.white,
                    backgroundColor: const Color(0x14FFFFFF),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  ),
                  icon: const Icon(Icons.logout_rounded, size: 16),
                  label: const Text('Leave', style: TextStyle(fontWeight: FontWeight.w600)),
                ),
              ]),
            ),
            Expanded(
              child: LayoutBuilder(
                builder: (context, stage) =>
                    ModernMediasfuGeneric(options: _optionsFor(stage, MediaQuery.sizeOf(context))),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Pill extends StatelessWidget {
  final Widget child;
  final Color background;
  const _Pill({required this.child, required this.background});

  @override
  Widget build(BuildContext context) => Container(
        height: 30,
        padding: const EdgeInsets.symmetric(horizontal: 12),
        alignment: Alignment.center,
        decoration: BoxDecoration(color: background, borderRadius: BorderRadius.circular(999)),
        child: child,
      );
}

class _RecordingDeclined extends StatelessWidget {
  final RecordingModalOptions options;
  const _RecordingDeclined({required this.options});

  @override
  Widget build(BuildContext context) {
    if (!options.isRecordingModalVisible) return const SizedBox.shrink();
    return ColoredBox(
      color: Colors.black54,
      child: Center(
        child: Card(
          margin: const EdgeInsets.all(24),
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
              Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(color: KitColors.warnSoft, borderRadius: BorderRadius.circular(14)),
                child: const Icon(Icons.lock_outline_rounded, color: KitColors.warn),
              ),
              const SizedBox(height: 12),
              Text('Recording is off for this visit', style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 8),
              const Text('The patient chose not to be recorded, so recording and AI-drafted notes are unavailable.'),
              const SizedBox(height: 12),
              FilledButton(onPressed: options.onClose, child: const Text('Close')),
            ]),
          ),
        ),
      ),
    );
  }
}
