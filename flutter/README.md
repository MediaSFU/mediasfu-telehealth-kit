# Telehealth kit: Flutter patient app

The patient side of the MediaSFU telehealth kit on `mediasfu_sdk`: open the visit link, consent, wait, and join the consult
when the doctor admits you. Doctors use the web desk (`../web`).

```bash
flutter pub get
flutter run
```

- The app reads the visit link (`https://clinic.example/visit/<id>#t=<token>`) from the address bar on web, or from a pasted
  link on mobile. Wire your SMS/WhatsApp deep links to pass the same URL.
- The API address is the link's origin unless you build with `--dart-define=KIT_SERVER_URL=https://api.example`.
- Camera and microphone permissions are declared for Android (`AndroidManifest.xml`) and iOS (`Info.plist`).
- `flutter test` covers link parsing, consent text and the first screen.
