# Study groups

The study hub links to `/study/groups` and `/study/groups/:groupId`. The static course pages remain at `/study/:id`. The group pages use the existing gathering and date-poll routes.

## Endpoints and permissions

In the tables below, **activity manager** means a member with effective `activity.write`, including ADMIN. **Group manager** means the eligible group leader, a co-leader of a study, or an activity manager. **Owner** means the eligible leader of a study or an activity manager; a 소모임 has no owner besides the activity managers. **Participant** means an approved member or group manager.

A co-leader (`CO_LEADER`, studies only) is an approved member of USER rank or higher whom the owner appointed. They run the study like the leader. Losing the approval or the rank ends that at once. `StudyAccessService.runs` holds the rule for running a group and `StudyAccessService.requireOwner` the one for what only the owner decides.

Group operations use `/api/study-groups`.

| Method and path suffix | Access |
| --- | --- |
| `GET /` | Guests receive recruiting and active cards with display fields only. Signed-in members also see proposals, ended groups and interest counts. `sort=interest` applies to signed-in requests. |
| `POST /` | USER or higher may propose. `direct=true` requires an activity manager, with a USER-or-higher leader. |
| `GET /{id}` | Signed-in members. Interest identities appear for group managers. |
| `PUT /{id}`, `POST /{id}/start` | Group managers. Start moves recruiting groups to active. |
| `POST /{id}/approve` | Activity managers. Approval moves proposals to recruiting. |
| `POST /{id}/end`, `PUT /{id}/leader` | Owner. A leader hands the study to one of its approved members; an activity manager may name any USER or higher. |
| `PUT /{id}/members/{studentId}/co-leader` | Owner of a study that has not ended. The member must be approved and of USER rank or higher. |
| `PUT /{id}/materials-open` | Owner of a study an officer has approved, also after it ended. `true` lets every member of USER rank or higher list and read the files of its rounds, with the uploader's name. |
| `POST /{id}/join` | USER or higher may apply to recruiting or active groups. ASSOCIATE may view groups and express interest. |
| `DELETE /{id}/members/me` | Signed-in members may withdraw or leave. A leader can leave after replacement. |
| `GET /{id}/participants` | USER or higher, for any study that is approved and not hidden, ended ones included. Approved members with name, generation, role and profile link. Never applications, removed members, student ids or attendance; it has its own DTO, `Participant`. |
| `GET /{id}/members` | Participants see approved members. Group managers also see pending applications. |
| `PUT /{id}/members/{studentId}`, `DELETE /{id}/members/{studentId}` | Group managers may decide pending applications and remove members. Removing a co-leader takes the owner. |
| `GET /{id}/interest` | Signed-in members see totals and breakdowns. Group managers also see respondent identities. |
| `PUT /{id}/interest`, `DELETE /{id}/interest` | Signed-in members submit or clear their own interest while the group is proposed or recruiting. |

Round and attendance operations use `/api/study-groups/{groupId}`.

| Method and path suffix | Access |
| --- | --- |
| `GET /sessions`, `GET /sessions/{sessionId}` | Participants. Open codes appear for group managers. |
| `POST /sessions`, `PUT /sessions/{sessionId}` | Group managers of recruiting or active groups. Round numbers are assigned per group. |
| `POST /sessions/{sessionId}/attendance/open`, `POST /sessions/{sessionId}/attendance/close` | Group managers. Opening requires a recruiting or active group and a round dated today or earlier in Seoul. |
| `GET /log` | USER or higher, for any study that is approved and not hidden, ended ones included. Rounds dated today or earlier with number, date, topic, what was done, how many were present and how many files. Never names, notes, places, links, homework or codes; it has its own DTO, `StudyLogDto`. |
| `GET /sessions/{sessionId}/attendance/roster` | Participants. Historical marks remain visible after a member leaves. |
| `PUT /sessions/{sessionId}/attendance/members/{studentId}` | Group managers can manually mark approved members on existing rounds at any group status, including rounds without a code. |
| `GET /attendance/rates`, `GET /attendance/rates.csv` | Group managers. |
| `POST /api/attendance/check-in` | Existing attendance code entry. Study check-in requires approved group membership. |

A rate includes past and current rounds tracked since a member was approved. Present and late marks count as attended. The first manual mark or first code opening starts tracking that round. A valid code can record a check-in after a manual absence while the code is open. Opening another code window retains the existing records.

| Method and path | Access |
| --- | --- |
| `GET /api/files?studyGroupId={id}&studySessionId={optionalRoundId}` | Participants. In a study with opened materials also USER or higher, who get the files of rounds only. |
| `POST /api/files` with `studyGroupId` and optional `studySessionId` | Participants. A supplied round must belong to the group. |
| Existing file detail, inline, primary download, attachment download and rich-media reads | Group files require participant access, or a round file of a study with opened materials. `StudyAccessService.canReadFile` decides for every one of them. Uploading, editing, deleting and recommending stay with participants; `readOnly` in the answer says so to the screens. |
| `PATCH /api/files/{id}/round` | Group managers put a study file without a round into a round of the same study, also after it ended. In a study with opened materials this shows the file to every member of USER rank or higher. |
| `GET /api/admin/club-forms`, `POST /api/admin/club-forms` | Activity managers for STUDY forms. ADMIN manages every category. |
| `PUT /api/admin/club-forms/{id}`, `DELETE /api/admin/club-forms/{id}`, `GET /api/admin/club-forms/{id}/responses`, `GET /api/admin/club-forms/{id}/aggregates` | Activity managers for STUDY forms. ADMIN manages every category. |
| Existing `/api/club-forms` list, detail and response routes | Signed-in members, with the existing response acceptance and deadline checks. |

## Persistence and notifications

| Migration | Changes |
| --- | --- |
| `V129__study_groups.sql` | Groups, membership and demand responses. |
| `V130__study_sessions_attendance.sql` | Study rounds and attendance linkage, status and source. Existing records default to `PRESENT` and `CODE`. |
| `V131__study_archive_materials.sql` | Group and optional round links on archive files. Group files use `GROUP` visibility. |
| `V132__study_group_leader_nullable.sql` | Allows vacant leadership and clears legacy deleted-leader markers. |
| `V177__study_page.sql` | Who a study is for, what to prepare, whether its round files are open, and what each round did. Existing files stay closed. |

Study notifications use the existing notification service and link to the group. Join requests notify the leader and the co-leaders, approvals notify the applicant, and opened attendance notifies approved members.

Deleting a leader's account ends their group and clears its leader. An activity manager can fill a vacant position without changing the group's status.

The generated API contract is in `backend/openapi.json`.
