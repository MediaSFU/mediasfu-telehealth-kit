import 'package:flutter_test/flutter_test.dart';
import 'package:telehealth_kit/kit_api.dart';
import 'package:telehealth_kit/main.dart';

void main() {
  test('parses a visit link and derives the API origin', () {
    final link = VisitLink.parse('https://clinic.example/visit/abc123#t=tok.en');
    expect(link, isNotNull);
    expect(link!.visitId, 'abc123');
    expect(link.token, 'tok.en');
    expect(link.apiBase.toString(), 'https://clinic.example');
  });

  test('rejects links without a token', () {
    expect(VisitLink.parse('https://clinic.example/visit/abc123'), isNull);
    expect(VisitLink.parse('https://clinic.example/other#t=x'), isNull);
  });

  test('fills consent placeholders', () {
    expect(fill('Talk to {doctorName} at {clinicName}', {'doctorName': 'Dr Rao', 'clinicName': 'X'}), 'Talk to Dr Rao at X');
  });

  testWidgets('starts on the link screen', (tester) async {
    await tester.pumpWidget(const TelehealthApp());
    expect(find.text('Open your visit'), findsOneWidget);
  });
}
