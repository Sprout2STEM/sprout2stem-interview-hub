// Plain-text email templates. Plain text keeps messages accessible, small and unlikely to be
// mistaken for marketing. Every message names the next step.

const SIGNATURE = "\n\n— Sprout2STEM Recruitment\nThis message was sent by the Sprout2STEM Interview Hub.";

export interface Rendered {
  subject: string;
  text: string;
}

export function signInCode(code: string): Rendered {
  return {
    subject: `Your Sprout2STEM sign-in code: ${code}`,
    text: `Your sign-in code is ${code}.\n\nIt expires in 10 minutes and can be used once. If you didn't try to sign in, you can ignore this email.${SIGNATURE}`,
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
