DRAFT - to be reviewed and signed by the treating doctor.

**Chief complaint**
Fever and body ache for 3 days.

**History**
Fever since 3 days, highest reported 101 F at home (reported). Body ache, mild headache. No cough, no breathlessness. Patient's words: "badan dard". Taking no regular medicines. No known drug allergies.

**Examination (as observed or reported)**
Appears comfortable on video, speaking full sentences. Temperature 101 F at home (reported).

**Assessment (as stated by the doctor)**
Likely viral fever.

**Plan**
Symptomatic treatment, fluids and rest. CBC if fever continues beyond 2 more days.

**Prescription draft**
- Paracetamol 500 mg, 1 tablet, every 6 hours if fever, 3 days, oral, after food.

**Red flags**
- Breathlessness, persistent vomiting, or rash: visit in person urgently.

**Follow-up**
- Video review in 3 days.

```json
{
  "schema": "mediasfu.telehealth.visit-note/v1",
  "language": "en",
  "summary": {
    "chiefComplaint": "Fever and body ache for 3 days.",
    "history": "Fever since 3 days, highest reported 101 F at home (reported). Body ache, mild headache. No cough, no breathlessness. Patient's words: \"badan dard\". Taking no regular medicines. No known drug allergies.",
    "examination": "Appears comfortable on video, speaking full sentences. Temperature 101 F at home (reported).",
    "assessment": "Likely viral fever.",
    "plan": "Symptomatic treatment, fluids and rest. CBC if fever continues beyond 2 more days.",
    "redFlags": ["Breathlessness, persistent vomiting, or rash: visit in person urgently."],
    "followUp": ["Video review in 3 days."]
  },
  "prescriptionDraft": {
    "items": [
      { "medicine": "Paracetamol", "strength": "500 mg", "dose": "1 tablet", "frequency": "every 6 hours if fever", "duration": "3 days", "route": "oral", "instructions": "after food" }
    ],
    "advice": ["Plenty of fluids", "Rest"],
    "investigations": ["CBC if fever continues beyond 2 more days"]
  },
  "review": { "status": "draft" }
}
```
