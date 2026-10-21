# Security

Do not post keys, patient details, recordings or visit notes in public issues.
Use MediaSFU's [support channel](https://mediasfu.com/support) for private reports.

Your MediaSFU API key and webhook secret belong only in `server/.env`. The web and
Flutter apps never see them; they talk to your kit server, which talks to MediaSFU.

The kit server keeps visits, consent records, notes and the audit trail in one
JSON file (`server/data/visits.json`, or `DATA_FILE`). That is fine for trying the kit, not for production:
move them to your own database, add sign-in for clinic staff, back them up and
encrypt them at rest before you see real patients.

MediaSFU does not offer a HIPAA Business Associate Agreement, end-to-end encryption
or guaranteed in-country processing today. Check your local rules; the README lists
the switches (recording off, AI notes off, data on your server) for stricter setups.
