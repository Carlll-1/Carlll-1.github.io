# GradeLink Architecture

```mermaid
flowchart LR
    Faculty([Faculty]) --> LMS
    Student([Student]) --> Portal

    subgraph A[System A - LMS Gradebook :5001]
        LMS[Flask app]
        LMSDB[(MySQL<br>gradelink_lms)]
        LMS --- LMSDB
    end

    subgraph B[System B - SIS :5002]
        API[REST API<br>/api/grades]
        Portal[Student Portal<br>/portal]
        Logs[Integration Logs<br>/admin/logs]
        SISDB[(MySQL<br>gradelink_sis)]
        API --- SISDB
        Portal --- SISDB
        Logs --- SISDB
    end

    LMS -- "POST /api/grades<br>JSON + X-API-Key" --> API
    API -- "accepted / rejected" --> LMS
```

## Grade release flow

```mermaid
sequenceDiagram
    participant F as Faculty
    participant L as LMS
    participant S as SIS
    F->>L: Save Draft (status DRAFT)
    F->>L: Submit Grades to SIS
    L->>L: create batch (batch_ref)
    loop up to MAX_RETRIES
        L->>S: POST /api/grades
    end
    alt SIS answers
        S->>S: validate each grade, store accepted ones
        S-->>L: accepted + rejected with reasons
        L->>L: RELEASED (locked) / REJECTED (with remarks), batch SENT
    else SIS unreachable
        L->>L: grades and batch PENDING
        F->>L: Resend (same batch_ref, SIS ignores duplicates)
    end
```

## Batch statuses (LMS)

| Status | Meaning |
|---|---|
| SENT | SIS processed the batch |
| PENDING | SIS was unreachable, can be resent |
| FAILED | SIS refused the whole batch (e.g. wrong API key), grades go back to DRAFT |
| SUPERSEDED | a newer submit of the same course took over this pending batch |
| CANCELLED | nothing was left to send when resending |
