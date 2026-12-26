import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:telehealth_kit/consult_room.dart';

void main() {
  testWidgets('an admitted patient goes straight to the room, without a form', (tester) async {
    final room = RoomCredentials.fromJson({
      'roomName': 'p12345678',
      'secret': 'test',
      'link': 'https://rooms.test/meet/p12345678/test',
      'userName': 'patient',
    });
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(body: ConsultRoom(creds: room, onLeave: () {})),
    ));
    expect(find.textContaining('Connecting to the consult room'), findsOneWidget);
    expect(find.byType(TextField), findsNothing);

    // Leave the screen and let the timers of the room run out.
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(minutes: 1));
  });
}
