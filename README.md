# MediaSFU telehealth kit: video visits with a waiting room and AI visit notes

A working clinic app to clone and make your own. Patients agree, wait and join from a link. Doctors admit them, talk on
any connection, and sign a visit note that AI has drafted.

[Live demo](https://mediasfu.com/showcases/telehealth) · [About the kit](https://mediasfu.com/solutions/telehealth) · [Get a free key](https://mediasfu.com/api-keys)

![The clinic desk with today's visits and the waiting room](docs/images/clinic-desk.webp)

## What you get

- **Clinic desk:** book visits, see who is waiting, admit the next patient, write and sign the note.
- **Patient link:** consent, camera check, place in the queue, then the visit. In the browser or in the Flutter app.
- **Consent that counts:** recording and AI notes stay off unless the patient agrees, and every choice is saved.
- **AI-drafted notes (optional):** the draft arrives by itself after the visit; the doctor edits and signs it.
- **Sign language for Deaf patients (optional):** an avatar signs what the doctor says, in ASL or BSL.
- **Your server, your records:** visits, consents and notes are kept by the kit's own small server, which also holds the key.

Want the smallest possible start instead? See
[starter-nextjs-telehealth](https://github.com/MediaSFU/starter-nextjs-telehealth).

**Add more when you need it:** [live translation](https://mediasfu.com/live-translation-api) in 50+ languages, [AI agents by web and phone](https://mediasfu.com/ai-agents) and [widgets](https://mediasfu.com/widgets/) for your website.

**Already meeting in Zoom, Teams or Google Meet?** [Meeting Assist](https://mediasfu.com/meeting-assist) adds live translation, captions and AI notes to the call you are in, with the Chrome extension or the MediaSFU app on Windows, Mac, Linux, iPhone and Android. Nobody else in the call installs anything. It's a separate MediaSFU product.

## Quick start (no MediaSFU account needed)

You need Node.js 22.18 or newer. It runs the server's TypeScript files as they are, so there is nothing to build. An older version
stops with `Unknown file extension ".ts"`.

```bash
git clone https://github.com/MediaSFU/mediasfu-telehealth-kit.git
cd mediasfu-telehealth-kit/server
npm install
cp .env.example .env
```

Set three values in `server/.env`: `MEDIASFU_MOCK=1`, `KIT_SIGNING_SECRET` (32 characters or more, for example from
`openssl rand -hex 32`) and `CLINIC_DESK_PASSCODE` (8 characters or more). Then:

```bash
npm start
```

In a second terminal, from the folder `mediasfu-telehealth-kit`:

```bash
cd web
npm install
npm run dev
```

1. Open <http://localhost:5173/desk>, sign in with your passcode and book a visit.
2. Open the patient link in another window and agree.
3. Back at the desk, press **Admit**.

You should see both sides enter the visit. In this mode the video area shows a placeholder; the next section turns on real
video. The server's tests run with `npm test` in `server/`. `npm run typecheck`
checks the types, in `server/` and in `web/`.

## Turn on real video

1. Get a sandbox API username and key at [mediasfu.com/api-keys](https://mediasfu.com/api-keys) (free to start). Put
   `MEDIASFU_API_USERNAME` and `MEDIASFU_API_KEY` in `server/.env` and set `MEDIASFU_MOCK=0`.
2. **Region.** `MEDIASFU_REGION=asia` makes rooms prefer MediaSFU's Mumbai media servers. It is a preference: if no Asia
   media server is available the room is placed in another region so the call still connects.
3. **Video quality.** Visits default to 320×180 (`QnHD`); staff can pick 640×360 or audio only per visit.
4. **Recording storage.** In the dashboard, set your own S3-compatible bucket (AWS in your region, Cloudflare R2, Google Cloud
   Storage, Wasabi, DigitalOcean Spaces, IBM, or any S3 endpoint). MediaSFU delivers final recordings there and deletes its
   copy 72 hours after completion.
5. **AI scribe (optional).** First, in the dashboard's room settings, turn on translation and AI notes for the account; rooms
   cannot enable features the account's room settings leave off (MediaSFU answers "Enabling of supportTranslation is not
   supported"). Then create a translation configuration with the AI note taker on:
   - `generateNotes`: on;
   - `enabled`: on for the AI note taker;
   - `persistArtifacts`: on (MediaSFU keeps the note so this server can fetch it; with it off there is nothing to fetch
     and you copy notes from the dashboard instead);
   - `prompt`: the contents of `scribe/scribe-prompt.txt` (replace `{{DOCTOR_LANGUAGE}}`; under 8,000 characters);
   - `llmNickName`: your own language-model credential, or MediaSFU's.
   Put its nickname in `MEDIASFU_SCRIBE_CONFIG`. Rooms are then created with `enableAiNotes: true` and this config, so
   they carry the AI note taker (and live translation, if configured) when the patient agrees to recording and AI-drafted
   notes. If the patient declines, the kit explicitly disables AI notes and does not fetch or import an AI draft.
6. **Webhooks (recommended).** Expose `POST /webhooks/mediasfu` over HTTPS, set `MEDIASFU_WEBHOOK_URL` and
   `MEDIASFU_WEBHOOK_SECRET`. The server checks the `x-webhook-signature` HMAC (hex HMAC-SHA256 of the raw body) and:
   - on `notes.completed`, fetches the room's note from `GET /v1/rooms/notes` with your API key and loads its JSON block as
     the visit's draft. The webhook itself never carries note text. A note the doctor already saved is never overwritten;
     the AI draft then waits behind **Replace my draft with the AI draft**;
   - on `recording.*`, logs the event per visit and flags recording without consent.
   `MEDIASFU_NOTES_ENDPOINT` defaults to `<rooms endpoint>/notes`. Without webhooks, **Check MediaSFU now** in the note
   editor fetches the same note, and pasting from the dashboard still works.
7. **Flutter.** `cd flutter && flutter run`. The app derives the API address from the visit link; set
   `--dart-define=KIT_SERVER_URL=https://api.example` if your API lives elsewhere. Add the Flutter web origin to
   `KIT_EXTRA_ORIGINS` if you serve the Flutter web build from another origin.

Swap the sandbox key for a production key when you launch.

## How a visit works

1. **Book.** Staff sign in at `/desk`, book a visit and send the patient link (SMS, WhatsApp, email). The token rides in the
   URL fragment, so web servers and logs never see it.
2. **Consent.** The patient checks camera and microphone, agrees to the consult and separately chooses whether it may be
   recorded. The server stores the choice with the consent version, time, and caregiver details if someone answers for them.
3. **Wait.** The patient sees their place in the queue. They hold no room credentials until the doctor admits them.
4. **Consult.** The doctor clicks **Admit**: the server creates the MediaSFU room (doctor as host, capacity 3, low-data video,
   region preference) and the patient's screen joins by itself. A banner shows when recording is on. If the patient declined,
   the recording control is replaced by a notice, and a `recording.started` webhook would flag the visit on the desk.
5. **Note.** When the consult ends, MediaSFU finishes the AI notes and sends `notes.completed`; the server fetches the note
   and fills the draft by itself (no copy-paste). The doctor checks and edits it, or writes the note, and signs it with their
   registration number. A signed note can no longer be edited.

## How it is built

```text
patient phone / browser                    clinic desk (browser)
  web app or Flutter app                     web app /desk
        │  visit link (#t=token)                   │  desk passcode -> token
        ▼                                          ▼
  ┌─────────────────────────── kit server (Node) ───────────────────────────┐
  │ visits · queue · consent records · notes · audit trail (JSON file)       │
  │ holds the MediaSFU API key; hands out a per-room secret after admission  │
  └──────────────────────────────┬───────────────────────────────────────────┘
                                 │ POST /v1/rooms/ (create on admit, join for the patient)
                                 ▼
                      MediaSFU rooms, recording, AI notes, translation
```

| Folder | What it is |
|---|---|
| `server/` | Node + Express, in TypeScript. What a visit and a note hold is described in `server/src/types.ts`. Visits, waiting-room queue, consent records, room proxy, note storage and signing, MediaSFU webhooks. Tests in `server/test/`. |
| `web/` | React (Vite) on `mediasfu-reactjs`, in TypeScript. `/desk` for clinic staff; `/visit/:id#t=…` for patients. |
| `flutter/` | Flutter patient app on `mediasfu_sdk`: open link → consent → waiting room → consult. |
| `scribe/` | The AI scribe prompt for MediaSFU AI notes, the visit-note JSON schema, and an example output. |
| `server/consent/consent-v1.json` | Consent wording (template). |

## Deaf patients

Set `SIGN_LANGUAGE` in `server/.env`, and the booking form gets a **Sign language** box. In those visits a 3D avatar signs what is
said in English: `asl` for American, `bsl` for British Sign Language. With `asl-both`, the patient's own ASL signing also becomes
captions for the doctor (beta, one sign at a time).

- The room keeps a free seat beside the avatar. Check what your local rules require for medical visits: a qualified interpreter
  can join the same room.
- If the avatar can't come, the visit opens anyway, and the doctor reads why at the top of the room.
- It needs your account's production key, a paid plan and sign credit, from $0.06 a minute. We turn it on for your account when
  you ask [support](mailto:support@mediasfu.com). [How it works](https://mediasfu.com/docs/usage/sign-assist/)

## Before you go live

- [ ] Replace the desk passcode with your own staff sign-in (SSO or your user database) and per-doctor accounts.
- [ ] Replace `server/src/store.ts` with your database (it has to offer the methods of `Store`); keep consent records and the audit trail append-only.
- [ ] Serve everything over HTTPS; put the web app and API on one origin (or set `KIT_EXTRA_ORIGINS`).
- [ ] Have your clinical and legal advisers adapt `consent-v1.json` (wording, languages, minors, caregivers). Bump `version`
      whenever the text changes; the server rejects consent given against an old version.
- [ ] Show each doctor's name, qualification and registration number to patients (India's Telemedicine Practice Guidelines
      ask platforms to do this).
- [ ] Decide retention for visits, notes and recordings, and how patients request copies or deletion.
- [ ] Set your recording bucket and AI providers in the regions your rules require.
- [ ] If you create health records in India, your platform (not the video layer) needs ABDM certification; map the signed
      visit note (`scribe/visit-note.schema.json`) to your FHIR records.
- [ ] US patients: MediaSFU does not offer a Business Associate Agreement today. Talk to MediaSFU before sending US PHI.

## Known limits

- Region placement is a preference, not a guarantee (see above).
- MediaSFU member names must be 2–10 letters or digits. The kit derives one per person per visit (`DrRao469`, `Asha717`) and
  sends the real name as `displayName`, which is what people see in the room.
- The waiting room runs in this server. MediaSFU's built-in in-room waiting room is not used.
- AI notes arrive about a minute after the consult ends (when the room closes). A note whose JSON block is missing or
  invalid is shown as Markdown for the doctor to read; nothing is filled in from it.
- A completed consultation with no transcript is shown separately from a note that is still pending. No clinical draft is
  filled from an artifact reporting zero transcript entries. Check microphone capture and the note-taker configuration
  before a new consultation; the doctor can always write the note manually.
- An arriving AI draft preserves text the doctor is editing. Replacing that text requires the doctor's explicit action.
  Signing first saves the visible draft; a failed save stops the signing action.
- The recording control is gated in the kit's UI. A determined host could still start recording another way; the webhook flag
  makes that visible.

## More

[Where data is processed and kept](https://mediasfu.com/data-residency) · [Flutter app](flutter/README.md) ·
[Kits and starters](https://mediasfu.com/kits) · [MediaSFU docs](https://mediasfu.com/docs/) · [Support](https://mediasfu.com/support)

MIT licensed.
