# Adult Adviser Review Packet

**For:** the trusted adult adviser asked to review the Sprout2STEM Interview Hub before it is used with real applicants.
**From:** the Sprout2STEM President and Recruitment Coordinator.
**Time needed:** about 45 minutes to read, plus any follow-up questions.

The Hub is a website Sprout2STEM built to run its volunteer recruitment: students apply, two student interviewers interview each applicant, and the President makes the final decisions. It has only ever been used with invented test people. Sprout2STEM has decided that **no real applicant information goes into it until you have reviewed and approved the items below.** You can approve, ask for changes, or say no to any item.

Nothing here is legal advice, and the Hub has not been reviewed by a lawyer. Sprout2STEM is a student-led organization and is not a registered nonprofit. If you think any part needs professional advice, please say so.

---

## A. Who can apply

- Applicants must be **13 or older**. The first screen asks only for an age group (under 13, 13 to 17, 18 or older), never a date of birth.
- Someone who chooses "under 13" sees a polite explanation and **nothing about them is saved**: no account, no cookie, no record. Automated tests check this.

**Approve?** ☐ Yes ☐ Yes, with changes ☐ No — notes:

## B. Parents and guardians of applicants aged 13 to 17

- The applicant enters a parent's or guardian's name and email. The Hub emails that person an explanation of how interviews work, with a link to acknowledge it.
- The applicant can't attend an interview until the acknowledgment is received.
- **This does not verify that the person is really the applicant's parent or guardian.** It only records that someone with access to that email address typed a name and confirmed. The Hub never claims otherwise.
- The parent or guardian does not get access to the application.
- Only the Recruitment Coordinator and the President can see the guardian's contact details, which are stored encrypted.

**Questions for you:** Is an email acknowledgment enough for interviews of 13–17-year-olds, or should Sprout2STEM add something (for example a phone call, or in-person interviews only for this age group)?

**Approve?** ☐ Yes ☐ Yes, with changes ☐ No — notes:

## C. What is collected

- Name, preferred name, optional pronouns, email, school and grade.
- Age group (not date of birth).
- Application answers and the departments the applicant chose.
- Interview times and attendance, and the scores and notes interviewers write.
- For applicants under 18: a parent's or guardian's name and email.
- Optional accommodation requests (for example extra time or captions). Details are encrypted.

**Not collected:** home address, phone number, date of birth, demographic information, photos or recordings.

**Approve?** ☐ Yes ☐ Yes, with changes ☐ No — notes:

## D. Who can see what

| Person | Sees |
|---|---|
| The applicant | Their own profile, application, interview details, and their decision once released. Never scores or notes |
| Interviewer | Only applicants they are assigned to interview. Can't see the other interviewer's scores until they submit their own |
| Department lead | Applicants who chose their department |
| Recruitment Coordinator | Applications and scheduling, but not scores or notes unless the President grants time-limited access (logged) |
| President | Everything, and makes the final decisions |

These rules are enforced by the database itself, not just by the screens. Automated tests check them for every role. Staff must accept a confidentiality agreement before seeing any applicant, and leaders use two-step sign-in.

**Approve?** ☐ Yes ☐ Yes, with changes ☐ No — notes:

## E. Interviews

- **Two assigned interviewers must be present** before an applicant is let into an online interview, so no applicant is interviewed one-on-one. If only one interviewer can make it, the interview should be rescheduled. An override exists for emergencies: it needs a written reason, is logged, and notifies the President.
- Online interviews use Google Meet. The applicant only receives the meeting link after both interviewers have joined and let them in.
- In-person interviews happen at a public location (the demo uses a community library room).
- **Interviews are never recorded.** The Hub has no recording feature.
- Interviewers declare conflicts of interest (for example a friend or relative applying); a declared conflict hides that applicant from them.
- **No AI or automatic scoring.** People make every decision, and the President records a written reason.

**Questions for you:** Are there rules for student interviewers you'd like added (for example a code of conduct, or an adult available during interview hours)?

**Approve?** ☐ Yes ☐ Yes, with changes ☐ No — notes:

## F. How long information is kept

These are proposals. Until you approve them, the Hub only **reports** what each rule would delete and deletes nothing automatically. After your approval is recorded, a Super Admin can switch on automatic deletion rule by rule. Each daily run is logged.

| Information | Proposed time | After that |
|---|---|---|
| Applications never submitted | 30 days after last change | Deleted |
| Interviewers' private notes | 30 days after decisions are released | Deleted |
| Applications and evaluations of applicants not accepted | 6 months (183 days) after decisions are released | Deleted (the account stays so they can apply again) |
| Attendance, device-check and email logs | 90 days | Deleted |
| Activity log (who did what in the Hub) | 2 years (730 days) | Deleted |
| Encrypted backups | 30 days after each backup | Deleted by the officers |
| Accepted applicants' applications | Not yet decided | Please advise |

Anyone can ask for their data to be deleted at any time. Sprout2STEM commits to doing it within 30 days. Deleted people stay deleted even if an older backup is restored.

**Questions for you:** Are these periods reasonable? How long should accepted volunteers' applications be kept?

**Approve?** ☐ Yes ☐ Yes, with changes ☐ No — notes:

## G. Security and backups (summary)

- Passwordless sign-in with one-time email codes; leaders also use an authenticator app.
- Sensitive details (guardian contact, accommodations, meeting links) are encrypted. Backups are encrypted before they leave the officer's computer; the decryption key is held offline by two people, with a paper copy in a sealed envelope that **we ask you to keep**.
- Every important action (decisions, access grants, deletions) is written to an activity log that can't be edited.
- Details: `docs/SECURITY.md` and `docs/OPERATIONS_RUNBOOK.md`.

**Questions for you:** Will you hold the sealed backup-key envelope? Who should be contacted if something goes wrong (see "Suspected data exposure" in the runbook)?

**Approve?** ☐ Yes ☐ Yes, with changes ☐ No — notes:

## H. Outside services

Everything must cost $0, and no payment card is added anywhere. The planned services are listed with their conditions in `docs/FREE_TIER_REGISTER.md`: hosting (to be confirmed), a database (Supabase Free), email (Resend, or the organization's own Google account), and Google Meet. Sprout2STEM confirms each service's free terms in writing before using it.

**Approve?** ☐ Yes ☐ Yes, with changes ☐ No — notes:

---

## Sign-off

I have reviewed items A–H above and the privacy notices in the appendix.

☐ I approve the Hub for use with real applicants as described.
☐ I approve, provided these changes are made first: ______________________________
☐ I do not approve yet.

Adviser name: ______________________ Date: ____________ Signature: ______________________

**After sign-off (for Sprout2STEM officers):** keep the signed packet with the President. In the Hub, go to Organization → Privacy and launch: mark each privacy notice as adviser-approved with a reference to this packet, record the adviser's approval, and only then may a Super Admin switch the data mode to real data and, rule by rule, turn on automatic deletion. If the adviser asked for changes to a notice, add a new notice version first (runbook → "Changing a privacy notice").

---

## Appendix: draft privacy notices

Version `draft-2026-12`. Applicants see the first notice. Applicants aged 13–17 see it with the addition below. Parents and guardians see their section followed by the applicant notice.

### Notice for applicants

**Who we are.** Sprout2STEM is a student-led STEM organization. This notice explains what the Interview Hub collects when you apply, why, and what you can do about it.

**What we collect.**
- Your name, preferred name, optional pronouns, email, school and grade.
- Your age group (13–17 or 18+). We do not ask for your date of birth.
- Your application answers and department choices.
- Interview times, attendance, and the notes and scores interviewers write.
- For applicants under 18: a parent or guardian's name and email.
- Optional accommodation requests.

We do not collect home addresses, phone numbers or demographic information. Interviews are not recorded.

**Who can see it.** You can see your profile, application, interview details and your decision once it's released. Interviewers see the applications of people they are assigned to interview. Department leads see applicants who chose their department. The recruitment coordinator manages applications and scheduling but does not see interview scores unless the President gives temporary access. The President makes final decisions and can see the full record. Interviewer notes, scores and discussions are never shown to applicants.

**Services we use.** The Hub runs on outside services for hosting, the database and email. Online interviews take place in Google Meet. We don't sell your information or use it for anything except recruitment.

**How long we keep it (provisional).** These periods are proposals waiting for review by an adult adviser: applications that are never submitted, 30 days after the deadline; applications and evaluations of people who are not accepted, 6 months after decisions are released; encrypted backups, deleted 30 days after they are made.

**Your choices.** You can withdraw your application at any time from your account page. You can also ask us to delete your data; we'll do it within 30 days.

**Contact.** Questions? Email the recruitment team (address to be filled in before launch).

### Addition for applicants aged 13–17

**If you're under 18.** We'll email a parent or guardian to explain how interviews work. They need to acknowledge it before your interview. This does not give them access to your application.

### Section for parents and guardians

**About the interview.** Interviews last about 45 minutes. Two student interviewers are always present, so your child is never interviewed one-on-one. Interviews are online in Google Meet or in person at a public location. Interviews are not recorded.

*(Followed by the applicant notice above.)*

**Note for the adviser:** the notice's retention section lists only the main periods. Table F is the complete proposed schedule; if you approve it, the notice should be updated to match before launch.
