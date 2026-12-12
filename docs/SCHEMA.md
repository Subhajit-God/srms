# Database schema (version 2)

Generated from backend/Config.gs. All columns are plain text except numeric ones. The first column of each sheet is its stable ID.

## Admin_Config
- AdminUserId
- email
- passwordHash
- status
- createdAt
- updatedAt

## School_Profile
- ProfileId
- schoolName
- address
- district
- state
- pinCode
- phone
- email
- website
- schoolCode
- headName
- logoFileId
- signatureFileId
- stampFileId
- updatedAt

## Academic_Years
- AcademicYearId
- label
- startDate
- endDate
- status
- isActive
- createdAt
- updatedAt

## Classes
- ClassId
- academicYearId
- className
- sortOrder
- status
- createdAt
- updatedAt

## Sections
- SectionId
- classId
- sectionName
- status
- createdAt
- updatedAt

## Subjects
- SubjectId
- subjectName
- status
- createdAt
- updatedAt

## Class_Subjects
- AssignmentId
- classId
- subjectId
- componentType
- sortOrder
- status
- createdAt
- updatedAt

## Students
- RecordId
- StudentId
- academicYearId
- fullName
- classId
- sectionId
- rollNo
- dob
- fatherName
- motherName
- address
- contact
- photoFileId
- status
- createdAt
- updatedAt

## Student_Custom_Fields
- FieldId
- studentId
- fieldKey
- fieldValue
- updatedAt

## Attendance
- AttendanceId
- studentId
- academicYearId
- date
- session
- status
- updatedAt
- updatedBy

## Attendance_Corrections
- CorrectionId
- attendanceId
- oldStatus
- newStatus
- reason
- actor
- timestamp

## Evaluations
- EvaluationId
- academicYearId
- evaluationName
- sequence
- status
- examDate
- marksDeadline
- updatedAt

## Evaluation_Config
- ConfigId
- evaluationId
- classId
- subjectId
- theoryFullMarks
- practicalFullMarks
- updatedAt

## Marks
- MarkId
- studentId
- evaluationId
- subjectId
- theoryMarks
- practicalMarks
- state
- updatedAt
- updatedBy

## Marks_History
- HistoryId
- markId
- oldTheory
- oldPractical
- newTheory
- newPractical
- actor
- timestamp

## Results
- ResultId
- studentId
- evaluationId
- total
- fullMarks
- percentage
- grade
- status
- detailJson
- calculatedAt

## Published_Results
- SnapshotId
- ResultId
- studentId
- evaluationId
- version
- publishedAt
- validityStatus
- verificationToken
- snapshotJson

## Rankings
- RankingId
- SnapshotId
- studentId
- rank
- scope
- isTie
- resolution

## Rank_Adjustments
- AdjustmentId
- RankingId
- reason
- oldRank
- newRank
- actor
- timestamp

## Remarks
- RemarkId
- studentId
- evaluationId
- remark
- updatedAt

## Notices
- NoticeId
- title
- body
- publishAt
- expiryAt
- status
- updatedAt

## Calendar_Events
- EventId
- title
- eventType
- startDate
- endDate
- notes
- updatedAt

## Exam_Timetable
- TimetableId
- evaluationId
- classId
- subjectId
- date
- startTime
- endTime
- room
- instructions

## Exam_Attendance
- ExamAttendanceId
- studentId
- timetableId
- status
- updatedAt

## Exam_Rooms
- RoomId
- roomName
- capacity
- status

## Seating_Allocations
- AllocationId
- timetableId
- roomId
- studentId
- seatNo

## Answer_Scripts
- ScriptId
- evaluationId
- classId
- subjectId
- received
- distributedTo
- returned
- staff
- date
- ack

## Teacher_Assignments
- TeacherAssignmentId
- teacherName
- classId
- subjectId
- evaluationId

## Marks_Submission_Status
- StatusId
- evaluationId
- classId
- subjectId
- teacherName
- deadline
- status
- submittedAt
- reviewed
- note

## Deployment_Log
- DeploymentId
- evaluationId
- version
- action
- actor
- timestamp
- details

## Audit_Log
- AuditId
- actor
- action
- entityType
- entityId
- timestamp
- details

## Backup_Log
- BackupId
- fileId
- createdAt
- checksum
- status
- schemaVersion
- details

## Document_Log
- DocumentId
- docType
- fileId
- params
- createdAt
- actor

## System_Settings
- SettingKey
- SettingValue
- updatedAt


### Settings keys added in stage 24 (stored in System_Settings, included in backups)
| Key | Type | Default | Meaning |
|---|---|---|---|
| `publicShowParents` | boolean | `false` | When `true` the public result page and the public result PDF also show father's and mother's name. Parent names always stay in the Students sheet and in administrator screens/PDFs. |

### Script Properties (never stored in the sheet, never in backups, never sent to the browser)
`SPREADSHEET_ID`, `FOLDER_PRIVATE`, `FOLDER_GENERATED`, `FOLDER_BACKUPS`, `GOOGLE_CLIENT_ID`, `ADMIN_SECRET_KEY`, `HMAC_PEPPER`, `PUBLIC_HMAC_KEY`, `FRONTEND_URL`, `FCM_SERVICE_ACCOUNT` (optional), `TURNSTILE_SECRET` (optional), `ALLOWED_DRIVE_USERS` (optional, e-mails the Drive review should accept), `SESSION_EPOCH` (counter; raising it signs out every session), `PUSH_DEVICES`, `NOTIFY_LOG`.

No sheet or column was added, removed or renamed in stage 24. Password hashes keep the format `v1$<iterations>$<salt>$<hash>`; a hash with fewer iterations than the current setting is upgraded automatically on the next successful login.
