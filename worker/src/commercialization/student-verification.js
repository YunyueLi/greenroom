/**
 * Student verification domain barrel.
 * Submodules live under ./student-verification/:
 *   shared.js        — crypto, domain/date eligibility, state, audit, mail wrapper
 *   institutions.js  — MOE + ROR directory search & signed institution tokens
 *   application.js   — application submit, school email OTP, evidence upload
 *   review.js        — admin review context, evidence retrieval, decisions, cleanup
 *   notifications.js — verification outcome notices & renewal reminders
 */
export {
  sendStudentTransactionalEmail,
  decryptStudentEvidenceSecret,
  evaluateStudentEligibility,
  studentVerifiedExpiry,
  studentState,
  auditStudentVerification,
  studentVerificationNoticeStatement,
} from "./student-verification/shared.js";
export { searchStudentInstitutions } from "./student-verification/institutions.js";
export {
  submitStudentApplication,
  startStudentEmailVerification,
  verifyStudentEmail,
  uploadStudentEvidence,
} from "./student-verification/application.js";
export {
  studentReviewContext,
  studentEvidenceObject,
  reviewStudentApplication,
  cleanupStudentVerification,
} from "./student-verification/review.js";
export {
  studentVerificationNoticeMessage,
  processStudentVerificationNotices,
  processStudentRenewalReminders,
} from "./student-verification/notifications.js";
