# Import data examples

[Call note](#call-note-txt) · [EEComm PDF](#eecomm-pdf)

Each example shows a source excerpt, the parser's record, the JSON built
for the model, and the saved model response. Only the relevant fields,
text, and candidates are shown. For PDF, Word, and Excel, the source blocks
show the text or cells from the file.

## Call note (.txt)

**1. Parser input · `1925_call_CCC_to_CC_Sud.txt`**

```text
CALL NOTE  —  2027-01-19 19:25
From: Camille Renard (Spokesperson FR, Elia)
To:   Julien Lambotte (Regional crisis cell lead South, Elia)
Medium: phone
Logged by: Jolien Van Acker
------------------------------------------------------------
CCC vérifie avec CC-Sud: 220.142 en service depuis 18h48, 220.143 hors service. Communiqué 19h00 à corriger.
```

**2. Parser output**

```json
{
  "locator": "L1-L8",
  "body": "[SYNTHETIC – EXERCISE // OEFENING // EXERCICE]\nCALL NOTE  —  2027-01-19 19:25\nFrom: Camille Renard (Spokesperson FR, Elia)\nTo:   Julien Lambotte (Regional crisis cell lead South, Elia)\nMedium: phone\nLogged by: Jolien Van Acker\n------------------------------------------------------------\nCCC vérifie avec CC-Sud: 220.142 en service depuis 18h48, 220.143 hors service. Communiqué 19h00 à corriger.\n",
  "source_time": "2027-01-19T18:25:00Z",
  "metadata": {
    "attribution": {
      "caller": "Camille Renard (Spokesperson FR, Elia)",
      "recipient": "Julien Lambotte (Regional crisis cell lead South, Elia)",
      "logger": "Jolien Van Acker",
      "status": "source_reported"
    },
    "summary_locator": "L8"
  }
}
```

**3. Model input**

```json
{
  "current": {
    "locator": "L1-L8",
    "body": "[SYNTHETIC – EXERCISE // OEFENING // EXERCICE]\nCALL NOTE  —  2027-01-19 19:25\nFrom: Camille Renard (Spokesperson FR, Elia)\nTo:   Julien Lambotte (Regional crisis cell lead South, Elia)\nMedium: phone\nLogged by: Jolien Van Acker\n------------------------------------------------------------\nCCC vérifie avec CC-Sud: 220.142 en service depuis 18h48, 220.143 hors service. Communiqué 19h00 à corriger.\n",
    "metadata": {
      "source_time": "2027-01-19T18:25:00Z",
      "attribution": {
        "caller": "Camille Renard (Spokesperson FR, Elia)",
        "logger": "Jolien Van Acker",
        "recipient": "Julien Lambotte (Regional crisis cell lead South, Elia)",
        "status": "source_reported"
      },
      "summary_locator": "L8"
    }
  },
  "preceding": []
}
```

**4. Model output**

```json
{
  "candidates": [
    {
      "kind": "property",
      "modality": "asserted",
      "name": "operating_status",
      "line": 8,
      "subject": "220.142",
      "time_text": "18h48",
      "value": "in_service"
    },
    {
      "kind": "property",
      "modality": "asserted",
      "name": "operating_status",
      "line": 8,
      "subject": "220.143",
      "value": "out_of_service"
    },
    {
      "kind": "communication",
      "modality": "asserted",
      "name": "correction_needed",
      "line": 8,
      "value_span": [
        71,
        97
      ],
      "subject": "Communiqué 19h00",
      "time_text": "19h00"
    }
  ]
}
```

## Teams (.json)

**1. Parser input · `CCP_CCI.json`**

```json
{
  "id": "180037362000011",
  "createdDateTime": "2027-01-19T16:47:00+01:00",
  "body": {
    "contentType": "text",
    "content": "220.135: tripped 16:42, patrol on its way."
  }
}
```

**2. Parser output**

```json
{
  "locator": "/messages/10",
  "body": "220.135: tripped 16:42, patrol on its way.",
  "source_time": "2027-01-19T15:47:00Z",
  "metadata": {
    "message_id": "180037362000011",
    "attribution": {
      "sender": "Mathieu Collard",
      "status": "source_reported"
    }
  }
}
```

**3. Model input**

```json
{
  "current": {
    "locator": "/messages/10",
    "body": "220.135: tripped 16:42, patrol on its way.",
    "metadata": {
      "source_time": "2027-01-19T15:47:00Z",
      "message_id": "180037362000011",
      "attribution": {
        "sender": "Mathieu Collard",
        "status": "source_reported"
      }
    }
  },
  "preceding": [
    {
      "locator": "/messages/8",
      "body": "Can Fluvius take Balen load via MV loops? How much?"
    }
  ]
}
```

**4. Model output**

```json
{
  "candidates": [
    {
      "kind": "occurrence",
      "modality": "asserted",
      "name": "trip",
      "line": 1,
      "value_span": [
        0,
        23
      ],
      "subject": "220.135",
      "time_text": "16:42",
      "observations": [
        {
          "name": "operating_status",
          "value": "out_of_service"
        }
      ]
    },
    {
      "kind": "property",
      "modality": "asserted",
      "name": "operating_status",
      "line": 1,
      "subject": "220.135",
      "value": "out_of_service"
    }
  ]
}
```

## WhatsApp (.txt)

**1. Parser input · `WhatsApp Chat - CC Sud terrain.txt`**

```text
19/01/2027, 18:49 - Amélie Masson: 220.142 en service! Merci à tous.
```

**2. Parser output**

```json
{
  "locator": "L18",
  "body": "220.142 en service! Merci à tous.",
  "source_time": "2027-01-19T17:49:00Z",
  "metadata": {
    "attribution": {
      "sender": "Amélie Masson",
      "status": "source_reported"
    }
  }
}
```

**3. Model input**

```json
{
  "current": {
    "locator": "L18",
    "body": "220.142 en service! Merci à tous.",
    "metadata": {
      "source_time": "2027-01-19T17:49:00Z",
      "attribution": {
        "sender": "Amélie Masson",
        "status": "source_reported"
      }
    }
  },
  "preceding": [
    {
      "locator": "L17",
      "body": "Sectionneurs dégelés et testés. Prêt pour manoeuvres."
    }
  ]
}
```

**4. Model output**

```json
{
  "candidates": [
    {
      "kind": "property",
      "modality": "observed",
      "name": "operating_status",
      "line": 1,
      "subject": "220.142",
      "value": "in_service"
    }
  ]
}
```

## Jabber (.txt)

**1. Parser input · `SYN_S3_crisis.txt`**

```text
[2027-02-25 11:22:00] <Lars Dewaele> Jabber room open. Teams/SharePoint/Pulse are down. Use this + phones.
```

**2. Parser output**

```json
{
  "locator": "L2",
  "body": "Jabber room open. Teams/SharePoint/Pulse are down. Use this + phones.",
  "source_time": "2027-02-25T10:22:00Z",
  "metadata": {
    "attribution": {
      "sender": "Lars Dewaele",
      "status": "source_reported"
    }
  }
}
```

**3. Model input**

```json
{
  "current": {
    "locator": "L2",
    "body": "Jabber room open. Teams/SharePoint/Pulse are down. Use this + phones.",
    "metadata": {
      "source_time": "2027-02-25T10:22:00Z",
      "attribution": {
        "sender": "Lars Dewaele",
        "status": "source_reported"
      }
    }
  },
  "preceding": []
}
```

**4. Model output**

No saved model response for this S3 message.

## Briefing transcript (.txt)

**1. Parser input · `1400_transcript_Main_crisis_room.txt`**

```text
[14:01:15] Koenraad Verbist: All planned works are postponed. Two elements can come back, I'll confirm. We pre-positioned patrollers in the Ardennes.
```

**2. Parser output**

```json
{
  "locator": "L7",
  "body": "All planned works are postponed. Two elements can come back, I'll confirm. We pre-positioned patrollers in the Ardennes.",
  "source_time": null,
  "metadata": {
    "attribution": {
      "speaker": "Koenraad Verbist",
      "status": "source_reported"
    },
    "transcript_time_text": "14:01:15"
  }
}
```

**3. Model input**

```json
{
  "current": {
    "locator": "L7",
    "body": "All planned works are postponed. Two elements can come back, I'll confirm. We pre-positioned patrollers in the Ardennes.",
    "metadata": {
      "source_time": null,
      "attribution": {
        "speaker": "Koenraad Verbist",
        "status": "source_reported"
      },
      "transcript_time_text": "14:01:15"
    }
  },
  "preceding": []
}
```

**4. Model output**

```json
{
  "candidates": [
    {
      "kind": "work",
      "modality": "asserted",
      "name": "planned_works_postponed",
      "line": 1,
      "subject": "All planned works",
      "work_state": "cancelled"
    }
  ]
}
```

## Email (.eml)

**1. Parser input · `1531_EXERCISE_Situation_N_0_Sud_Luxembourg.eml`**

```text
Date: Tue, 19 Jan 2027 15:31:00 +0100
From: Julien Lambotte <julien.lambotte@elia.example>
Subject: [EXERCISE] Situation N-0 Sud-Luxembourg

Suite à la perte des liaisons 220.142 et 220.143 Arlon-Bastogne (15h12), la région Arlon / Sud-Luxembourg est alimentée en N-0 via 220.149/150. Un incident supplémentaire entraînerait une perte totale d'alimentation de la région.
```

**2. Parser output**

```json
{
  "locator": "mime:1",
  "body": "Suite à la perte des liaisons 220.142 et 220.143 Arlon-Bastogne (15h12), la région Arlon / Sud-Luxembourg est alimentée en N-0 via 220.149/150. Un incident supplémentaire entraînerait une perte totale d'alimentation de la région.",
  "source_time": "2027-01-19T14:31:00Z",
  "metadata": {
    "attribution": {
      "sender": "Julien Lambotte",
      "sender_email": "julien.lambotte@elia.example",
      "sender_header": "Julien Lambotte <julien.lambotte@elia.example>",
      "recipient": "Luc Weber <luc.weber@creos_luxembourg.example>, Nathalie Pirard <nathalie.pirard@ores.example>",
      "cc": "Thomas Lemaire <thomas.lemaire@elia.example>",
      "status": "source_reported"
    },
    "subject": "[EXERCISE] Situation N-0 Sud-Luxembourg"
  }
}
```

**3. Model input**

```json
{
  "current": {
    "locator": "mime:1",
    "lines": [
      {
        "line_id": 3,
        "text": "Suite à la perte des liaisons 220.142 et 220.143 Arlon-Bastogne (15h12), la région Arlon / Sud-Luxembourg est alimentée en N-0 via 220.149/150. Un incident supplémentaire entraînerait une perte totale d'alimentation de la région."
      }
    ],
    "metadata": {
      "source_time": "2027-01-19T14:31:00Z",
      "attribution": {
        "cc": "Thomas Lemaire <thomas.lemaire@elia.example>",
        "recipient": "Luc Weber <luc.weber@creos_luxembourg.example>, Nathalie Pirard <nathalie.pirard@ores.example>",
        "sender": "Julien Lambotte",
        "sender_email": "julien.lambotte@elia.example",
        "sender_header": "Julien Lambotte <julien.lambotte@elia.example>",
        "status": "source_reported"
      },
      "subject": "[EXERCISE] Situation N-0 Sud-Luxembourg"
    }
  },
  "preceding": []
}
```

**4. Model output**

```json
{
  "candidates": [
    {
      "kind": "property",
      "modality": "asserted",
      "name": "operating_status",
      "line": 3,
      "subject": "220.142",
      "time_text": "15h12",
      "value": "out_of_service"
    },
    {
      "kind": "property",
      "modality": "asserted",
      "name": "operating_status",
      "line": 3,
      "subject": "220.143",
      "time_text": "15h12",
      "value": "out_of_service"
    }
  ]
}
```

## EEComm (.pdf)

**1. Parser input · `EECOMM_SYN-2027-S1_v04_1755.pdf`**

```text
Updated Tuesday, 19 January 2027 17:55:00 by CCP secretary
Federal coordination: NCCN notified 16:58. Evening peak shortfall up to 700 MW: tranches 7+8 PREPARED (not
activated), call to reduce consumption published 17:48.
NCCN notified 16:58. FOD Economie update v2 17:00. Call for consumption reduction published 17:48 (Powerindicator
orange).
```

**2. Parser output**

```json
{
  "locator": "page:1",
  "body": "Federal coordination: NCCN notified 16:58. Evening peak shortfall up to 700 MW: tranches 7+8 PREPARED (not\nactivated), call to reduce consumption published 17:48.",
  "source_time": "2027-01-19T16:55:00Z",
  "metadata": {
    "snapshot": "EECOMM_SYN-2027-S1_v04_1755.pdf",
    "page": 1,
    "attribution": {
      "sender": "CCP secretary",
      "status": "source_reported"
    }
  }
}
```

**3. Model input**

```json
{
  "current": {
    "locator": "page:1",
    "clauses": [
      {
        "span": "p2",
        "text": "Evening peak shortfall up to 700 MW: tranches 7+8 PREPARED (not\nactivated)"
      },
      {
        "span": "p5",
        "text": "Call for consumption reduction published 17:48 (Powerindicator\norange)"
      }
    ],
    "metadata": {
      "source_time": "2027-01-19T16:55:00Z",
      "snapshot": "EECOMM_SYN-2027-S1_v04_1755.pdf",
      "page": 1,
      "attribution": {
        "sender": "CCP secretary",
        "status": "source_reported"
      }
    }
  },
  "preceding": [],
  "evidence_only": true
}
```

**4. Model output**

```json
{
  "candidates": [
    {
      "kind": "communication",
      "modality": "asserted",
      "name": "source_report",
      "span": "p5"
    }
  ]
}
```

The PDF also contains “tranches 7+8 PREPARED (not activated).” The backend added the `planned work_update` for that passage with its preparation rule. That item is absent from the model response.

## Excel log (.xlsx)

**1. Parser input · `Crisis_Logging_SYN-2027-S1.xlsx`**

```json
{
  "A20": "18u53",
  "B20": "CCNO",
  "C20": "open",
  "D20": "schatting: over ca. 40 min 1 rijstrook vrij (CCI)"
}
```

**2. Parser output**

```json
{
  "locator": "'380-141 Nevele'!20:20",
  "body": "18u53\tCCNO\topen\tschatting: over ca. 40 min 1 rijstrook vrij (CCI)",
  "source_time": null,
  "metadata": {
    "sheet": "380-141 Nevele",
    "row": 20
  }
}
```

**3. Model input**

```json
{
  "current": {
    "locator": "'380-141 Nevele'!20:20",
    "lines": [
      {
        "line_id": 1,
        "text": "18u53\tCCNO\topen\tschatting: over ca. 40 min 1 rijstrook vrij (CCI)"
      }
    ],
    "metadata": {
      "source_time": null,
      "sheet": "380-141 Nevele",
      "row": 20
    }
  },
  "preceding": []
}
```

**4. Model output**

```json
{
  "candidates": [
    {
      "kind": "occurrence",
      "modality": "forecast",
      "name": "lane_reopening",
      "line": 1,
      "value_span": [
        28,
        65
      ],
      "subject": "1 rijstrook",
      "qualifier": "schatting"
    }
  ]
}
```

## Social post (.csv)

**1. Parser input · `social_media_export.csv`**

```csv
timestamp,platform,account,lang,text,label
2027-01-19T14:12:00+01:00,X,@KMI_synthetic,nl,Code oranje voor windstoten tot 110 km/u aan de kust en ijzel in de Ardennen vanaf 14u. #stormAurel,[SYNTHETIC – EXERCISE // OEFENING // EXERCICE]
```

**2. Parser output**

```json
{
  "locator": "row:2",
  "body": "Code oranje voor windstoten tot 110 km/u aan de kust en ijzel in de Ardennen vanaf 14u. #stormAurel",
  "source_time": "2027-01-19T13:12:00Z",
  "metadata": {
    "account": "@KMI_synthetic",
    "platform": "X"
  }
}
```

**3. Model input**

```json
{
  "current": {
    "locator": "row:2",
    "lines": [
      {
        "line_id": 1,
        "text": "Code oranje voor windstoten tot 110 km/u aan de kust en ijzel in de Ardennen vanaf 14u. #stormAurel"
      }
    ],
    "metadata": {
      "source_time": "2027-01-19T13:12:00Z",
      "account": "@KMI_synthetic",
      "platform": "X"
    }
  },
  "preceding": []
}
```

**4. Model output**

```json
{
  "candidates": [
    {
      "kind": "communication",
      "modality": "asserted",
      "name": "weather_warning",
      "line": 1,
      "value_span": [
        0,
        87
      ],
      "subject": "Code oranje",
      "time_text": "vanaf 14u"
    }
  ]
}
```

## SMS broadcast (.csv)

**1. Parser input · `sms_broadcast_log.csv`**

```csv
timestamp,system,audience,lang,text,label
2027-01-19T14:03:00+01:00,Actito,All crisis staff,en,[EXERCISE] Storm Aurel: crisis cells activated 14:00. Crisis staff on standby report to crisis rooms. Teams channel SYN-2027-S1.,[SYNTHETIC – EXERCISE // OEFENING // EXERCICE]
```

**2. Parser output**

```json
{
  "locator": "row:2",
  "body": "[EXERCISE] Storm Aurel: crisis cells activated 14:00. Crisis staff on standby report to crisis rooms. Teams channel SYN-2027-S1.",
  "source_time": "2027-01-19T13:03:00Z",
  "metadata": {
    "system": "Actito",
    "audience": "All crisis staff"
  }
}
```

**3. Model input**

```json
{
  "current": {
    "locator": "row:2",
    "lines": [
      {
        "line_id": 1,
        "text": "[EXERCISE] Storm Aurel: crisis cells activated 14:00. Crisis staff on standby report to crisis rooms. Teams channel SYN-2027-S1."
      }
    ],
    "metadata": {
      "source_time": "2027-01-19T13:03:00Z",
      "system": "Actito",
      "audience": "All crisis staff"
    }
  },
  "preceding": []
}
```

**4. Model output**

```json
{
  "candidates": [
    {
      "kind": "work",
      "modality": "planned",
      "name": "report_to_crisis_rooms",
      "line": 1,
      "value_span": [
        73,
        96
      ],
      "subject": "Crisis staff on standby",
      "participants": {
        "actor": "Crisis staff on standby",
        "assignee": "Crisis staff on standby",
        "requester": null,
        "reporter": null,
        "resource": null,
        "recipient": null,
        "team": null
      },
      "work_state": "planned"
    }
  ]
}
```

## Word form (.docx)

**1. Parser input · `1656_Notification_form_NCCN_Elia_16.docx`**

```text
evening peak shortfall up to 700 MW 18:00-19:00
```

**2. Parser output**

```json
{
  "locator": "word/document.xml",
  "body": "evening peak shortfall up to 700 MW 18:00-19:00",
  "source_time": null
}
```

**3. Model input**

```json
{
  "current": {
    "locator": "word/document.xml",
    "lines": [
      {
        "line_id": 16,
        "text": "evening peak shortfall up to 700 MW 18:00-19:00"
      }
    ],
    "metadata": {
      "source_time": null
    }
  },
  "preceding": []
}
```

**4. Model output**

```json
{
  "candidates": [
    {
      "kind": "property",
      "modality": "asserted",
      "name": "interrupted_load_mw",
      "line": 16,
      "subject": "evening peak shortfall",
      "qualifier": "up to",
      "time_text": "18:00-19:00",
      "value": 700
    }
  ]
}
```

## Word press release (.docx)

**1. Parser input · `1540_published_Storm_Aurel_windparken_op_zee_.docx`**

```text
Door storm Aurel zijn de windparken in het Belgische deel van de Noordzee automatisch stilgelegd. Ongeveer 1.900 MW windproductie is tijdelijk niet beschikbaar.
```

**2. Parser output**

```json
{
  "locator": "word/document.xml",
  "body": "Door storm Aurel zijn de windparken in het Belgische deel van de Noordzee automatisch stilgelegd. Ongeveer 1.900 MW windproductie is tijdelijk niet beschikbaar.",
  "source_time": "2027-01-19T14:40:00Z"
}
```

**3. Model input**

```json
{
  "current": {
    "locator": "word/document.xml",
    "lines": [
      {
        "line_id": 6,
        "text": "Door storm Aurel zijn de windparken in het Belgische deel van de Noordzee automatisch stilgelegd. Ongeveer 1.900 MW windproductie is tijdelijk niet beschikbaar."
      }
    ],
    "metadata": {
      "source_time": "2027-01-19T14:40:00Z"
    }
  },
  "preceding": []
}
```

**4. Model output**

```json
{
  "candidates": [
    {
      "kind": "occurrence",
      "modality": "asserted",
      "name": "generation_outage",
      "line": 6,
      "value_span": [
        23,
        93
      ],
      "subject": "de windparken in het Belgische deel van de Noordzee",
      "qualifier": "tijdelijk",
      "observations": [
        {
          "name": "operating_status",
          "value": "out_of_service"
        }
      ]
    }
  ]
}
```

## HTML press article (.html)

**1. Parser input · `1655_news_De_Dagelijkse_Stroom.html`**

```html
<p>Op de E40 in Nevele is een hoogspanningskabel op de rijbaan gevallen. Een auto werd geraakt en vatte vuur. De brandweer is ter plaatse.</p>
```

**2. Parser output**

```json
{
  "locator": "paragraph:1",
  "body": "Op de E40 in Nevele is een hoogspanningskabel op de rijbaan gevallen. Een auto werd geraakt en vatte vuur. De brandweer is ter plaatse.",
  "source_time": "2027-01-19T15:55:00Z",
  "metadata": {
    "outlet": "De Dagelijkse Stroom"
  }
}
```

**3. Model input**

```json
{
  "current": {
    "locator": "paragraph:1",
    "lines": [
      {
        "line_id": 5,
        "text": "Op de E40 in Nevele is een hoogspanningskabel op de rijbaan gevallen. Een auto werd geraakt en vatte vuur. De brandweer is ter plaatse."
      }
    ],
    "metadata": {
      "source_time": "2027-01-19T15:55:00Z",
      "outlet": "De Dagelijkse Stroom"
    }
  },
  "preceding": []
}
```

**4. Model output**

```json
{
  "candidates": [
    {
      "kind": "occurrence",
      "modality": "hearsay",
      "name": "line_fell_on_roadway",
      "line": 5,
      "value_span": [
        27,
        78
      ],
      "subject": "een hoogspanningskabel",
      "observations": [
        {
          "name": "incident_event",
          "value": "service_interruption"
        }
      ]
    }
  ]
}
```

## Whiteboard note (.txt)

**1. Parser input · `1650_Handgeschreven_notitie_whitebo.txt`**

```text
Nevele 380.141: geleider op E40, 1,8 km. Brandweer: NIET geaard (16u10) -> aarding 16u57?? wie belt brandweer??
```

**2. Parser output**

```json
{
  "locator": "L1-L6",
  "body": "Nevele 380.141: geleider op E40, 1,8 km. Brandweer: NIET geaard (16u10) -> aarding 16u57?? wie belt brandweer??",
  "source_time": "2027-01-19T15:50:00Z",
  "metadata": {
    "attribution": {
      "sender": "Eline Moerman",
      "status": "source_reported"
    }
  }
}
```

**3. Model input**

```json
{
  "current": {
    "locator": "L1-L6",
    "lines": [
      {
        "line_id": 4,
        "text": "Nevele 380.141: geleider op E40, 1,8 km. Brandweer: NIET geaard (16u10) -> aarding 16u57?? wie belt brandweer??"
      }
    ],
    "metadata": {
      "source_time": "2027-01-19T15:50:00Z",
      "attribution": {
        "sender": "Eline Moerman",
        "status": "source_reported"
      }
    }
  },
  "preceding": []
}
```

**4. Model output**

```json
{
  "candidates": [
    {
      "kind": "occurrence",
      "modality": "asserted",
      "name": "line_contact_with_roadway",
      "line": 4,
      "value_span": [
        15,
        28
      ],
      "subject": "Nevele 380.141"
    }
  ]
}
```

## Inputs that skip the model

```text
Grid CSVs, rosters and profile YAML → reference records and rules
Grid GeoJSON                       → map geometry
Prepared claims JSON               → claims submitted directly to the API
```

[Dataset files](../data/1_dataset_for_teams) · [Parser routing](../backend/import_dataset.py)
