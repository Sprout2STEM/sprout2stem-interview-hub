// Plain-text email templates. Plain text keeps messages accessible, small and unlikely to be
// mistaken for marketing. Every message names the next step.

const SIGNATURE = "\n\n— Sprout2STEM Recruitment\nThis message was sent by the Sprout2STEM Interview Hub.";

export interface Rendered {
  subject: string;
  text: string;
}

export function verificationCode(code: string, purpose: "sign_in" | "sign_up" | "password_reset" | "step_up" | "admin_setup", ttlSeconds: number): Rendered {
  const what = {
    sign_in: "sign in", sign_up: "finish creating your account", password_reset: "reset your password", step_up: "confirm this request",
    admin_setup: "choose the /admin password for the Interview Hub",
  }[purpose];
  const lasts = ttlSeconds < 120 ? `${ttlSeconds} seconds` : `${Math.round(ttlSeconds / 60)} minutes`;
  return {
    subject: `Your Sprout2STEM verification code: ${code}`,
    text: `Use this code to ${what}: ${code}\n\nIt expires in ${lasts} and can be used once. If it expires, choose "Resend verification code" to get a new one.\n\nIf you didn't ask for this, you can ignore this email. Nobody can sign in without your password and this code.${SIGNATURE}`,
  };
}

export function applicationSubmitted(name: string, cycle: string, url: string): Rendered {
  return {
    subject: "We received your Sprout2STEM application",
    text: `Hi ${name},\n\nThanks for applying to ${cycle}. Your application has been submitted.\n\nYou can check your status at any time: ${url}${SIGNATURE}`,
  };
}

export function invitedToInterview(name: string, url: string): Rendered {
  return {
    subject: "Choose your Sprout2STEM interview time",
    text: `Hi ${name},\n\nYou're invited to interview. Choose a time that works for you here: ${url}${SIGNATURE}`,
  };
}

export function meetingStarting(name: string, url: string): Rendered {
  return {
    subject: "Your Sprout2STEM interview is ready",
    text: `Hi ${name},\n\nYour interviewer is ready for your interview now. Sign in and join from your interview page: ${url}\n\nIt runs in your browser; allow your camera and microphone when asked.${SIGNATURE}`,
  };
}

export function interviewBooked(name: string, when: string, mode: string, url: string): Rendered {
  return {
    subject: "Your Sprout2STEM interview is booked",
    text: `Hi ${name},\n\nYour interview is booked for ${when} (${mode}).\n\nInstructions and the device check are here: ${url}${SIGNATURE}`,
  };
}

export function interviewReminder(name: string, when: string, url: string, lead: string): Rendered {
  return {
    subject: `Reminder: Sprout2STEM interview ${lead}`,
    text: `Hi ${name},\n\nThis is a reminder that your interview is ${when}.\n\nOpen your interview page a few minutes early: ${url}${SIGNATURE}`,
  };
}

export function interviewCancelled(name: string, url: string): Rendered {
  return {
    subject: "Your Sprout2STEM interview was cancelled",
    text: `Hi ${name},\n\nYour interview was cancelled. Please choose a new time or contact the recruitment team: ${url}${SIGNATURE}`,
  };
}

export function interviewerAssigned(name: string, when: string, url: string): Rendered {
  return {
    subject: "New interview assigned to you",
    text: `Hi ${name},\n\nYou've been assigned an interview on ${when}. Review the interview kit before you join: ${url}${SIGNATURE}`,
  };
}

export function scorecardOverdue(name: string, url: string, hours: number): Rendered {
  return {
    subject: "Scorecard reminder",
    text: `Hi ${name},\n\nYour scorecard for a recent interview is still open (${hours} hours after the interview). Please submit it while the interview is fresh: ${url}${SIGNATURE}`,
  };
}

export function decisionReady(name: string, url: string): Rendered {
  return {
    subject: "Your Sprout2STEM application decision is ready",
    text: `Hi ${name},\n\nA decision on your application is ready. Sign in to see it: ${url}${SIGNATURE}`,
  };
}

export function guardianRequest(applicantFirstName: string, url: string, expires: string): Rendered {
  return {
    subject: `${applicantFirstName} applied to Sprout2STEM — please review`,
    text:
      `Hello,\n\n${applicantFirstName} listed you as their parent or guardian on an application to Sprout2STEM, a student-led STEM organization.\n\n` +
      `Before ${applicantFirstName} can take part in an interview, we ask a parent or guardian to read how the interview works and how information is handled, and to acknowledge it here:\n${url}\n\n` +
      `This link expires on ${expires}. If you don't know ${applicantFirstName} or didn't expect this email, you can ignore it.${SIGNATURE}`,
  };
}

export function adminAlert(title: string, body: string, url: string): Rendered {
  return { subject: `[Interview Hub] ${title}`, text: `${body}\n\n${url}${SIGNATURE}` };
}

const FORMAT_LABEL: Record<string, string> = { online: "Online (Google Meet)", in_person: "In person", either: "Either is fine" };

/** To the team's notification addresses when an applicant asks for an interview. */
export function interviewRequestToTeam(r: {
  name: string; email: string; ageGroup: string; departments: string[]; preferred: string; format: string; notes: string | null; url: string;
}): Rendered {
  return {
    subject: `New interview request: ${r.name}`,
    text: [
      `${r.name} submitted an application and asked for an interview.`,
      "",
      `Email: ${r.email}`,
      `Age group: ${r.ageGroup === "13_17" ? "13 to 17" : "18 or older"}`,
      `Departments (in order of preference): ${r.departments.join(", ") || "none chosen"}`,
      `When they're available: ${r.preferred}`,
      `Interview format: ${FORMAT_LABEL[r.format] ?? r.format}`,
      ...(r.notes ? [`Anything else: ${r.notes}`] : []),
      "",
      `Review the application and approve or decline the request in the admin portal:\n${r.url}`,
    ].join("\n") + SIGNATURE,
  };
}

/** To the team's notification addresses when an applicant submits their application. */
export function applicationSubmittedToTeam(r: {
  name: string; applicantId: string; grade: string | null; email: string; ageGroup: string; departments: string[]; submitted: string; url: string;
}): Rendered {
  return {
    subject: `New application: ${r.name} (${r.departments.join(", ") || "no department"})`,
    text: [
      `${r.name} submitted an application.`,
      "",
      `Applicant ID: ${r.applicantId}`,
      `Department: ${r.departments.join(", ") || "none chosen"}`,
      `Grade: ${r.grade || "not given"}`,
      `Email: ${r.email}`,
      `Age group: ${r.ageGroup === "13_17" ? "13 to 17" : "18 or older"}`,
      `Submitted: ${r.submitted}`,
      "",
      `Read their answers in the admin portal:\n${r.url}`,
    ].join("\n") + SIGNATURE,
  };
}

/** To the Sprout2STEM Gmail (and the team notification addresses) for every open interview request. */
export function openRequestToTeam(r: {
  reference: string; name: string; email: string; grade: string; school: string | null; ageGroup: "13_17" | "18_plus";
  guardian: string | null; department: string; times: string; answers: { label: string; answer: string }[]; adminUrl: string;
}): Rendered {
  return {
    subject: `Interview request: ${r.name} (${r.department})`,
    text: [
      `${r.name} asked for an interview. Reply to them at ${r.email}.`,
      "",
      `Reference: ${r.reference}`,
      `Department: ${r.department}`,
      `Email: ${r.email}`,
      `Grade: ${r.grade}`,
      `School: ${r.school ?? "not given"}`,
      `Age group: ${r.ageGroup === "13_17" ? "13 to 17" : "18 or older"}`,
      ...(r.guardian ? [`Parent or guardian's email: ${r.guardian}`] : []),
      `When they're free: ${r.times}`,
      "",
      "Their answers:",
      ...r.answers.flatMap((a) => ["", a.label, a.answer]),
      "",
      `All requests are in the admin page:\n${r.adminUrl}`,
    ].join("\n") + SIGNATURE,
  };
}

/** To an applicant when the team clicks "Email it" on their interview call. */
export function callInvite(r: { title: string; url: string; backupUrl: string | null }): Rendered {
  return {
    subject: "Your Sprout2STEM interview link",
    text: [
      "The Sprout2STEM team is ready for your interview.",
      "",
      `Open this link on a computer or phone with a camera and microphone:\n${r.url}`,
      "",
      "You'll see yourself first. Click \"Ask to join\", then wait a moment for the team to let you in.",
      ...(r.backupUrl ? ["", `If the video doesn't connect, use this Google Meet link instead:\n${r.backupUrl}`] : []),
      "",
      "Keep this link to yourself: it's only for you.",
    ].join("\n") + SIGNATURE,
  };
}

export function interviewRequestReceived(name: string, url: string): Rendered {
  return {
    subject: "We received your interview request",
    text: `Hi ${name},\n\nThanks for applying to Sprout2STEM! We received your application and your interview request. The recruitment team will review it and email you when you can choose an interview time.\n\nYou can check your status any time:\n${url}${SIGNATURE}`,
  };
}

export function interviewRequestDeclined(name: string, note: string | null, url: string): Rendered {
  return {
    subject: "About your Sprout2STEM interview request",
    text: `Hi ${name},\n\nThank you for applying. We aren't able to offer you an interview this round.${note ? `\n\nA note from the team: ${note}` : ""}\n\nWe hope you'll apply again next time.\n${url}${SIGNATURE}`,
  };
}
