import type { LessonCopy } from "./executive-curriculum";

export const en: Record<string, LessonCopy> = {
  basics: {
    title: "AI at work",
    concept:
      "Use AI for drafts and summaries. Check important facts against the original records before using them.",
    exercise:
      "Ask for a briefing on three fictional tasks and check each claim against the input.",
    question: "A draft contains an unexpected number. What comes first?",
    options: [
      "Send it to the MD",
      "Check the number against the source",
      "Replace it with a guess",
    ],
  },
  prompting: {
    title: "Writing precise instructions",
    concept:
      "State the goal, authorized sources, time window and output format. Ask for gaps to be identified.",
    exercise:
      "Compare a vague prompt with a specific prompt for the same notes. Which output is easier to review?",
    question: "What should a reviewable report request specify?",
    options: [
      "Sources, period and format",
      "Only the brand name",
      "Only the desired length",
    ],
  },
  privacy: {
    title: "Protecting personal information",
    concept:
      "Select the minimum information needed before using an external AI service. Use fictional material for training.",
    exercise:
      "Remove identifying details and contact information from a fictional candidate note before summarizing it.",
    question: "What belongs in a practice prompt?",
    options: [
      "A passport photo",
      "An entire employee file",
      "A fictional example without personal information",
    ],
  },
  evidence: {
    title: "Checking evidence and decisions",
    concept:
      "Separate verified facts, interpretation, uncertainty and proposed decisions so reviewers can trace each source.",
    exercise:
      "Classify each sentence of a sample briefing as a fact, an interpretation or a proposed decision.",
    question: "How should a report describe missing conversion data?",
    options: [
      "Conversion is zero",
      "Conversion data is unavailable",
      "Copy last week's figure",
    ],
  },
  planning: {
    title: "Daily planning and delegation",
    concept:
      "Define the outcome, owner and review time for each task. Check authority before assigning it.",
    exercise:
      "Prioritize three fictional tasks and record their outcomes, approval requirements and due dates.",
    question:
      "What should you do when AI proposes assigning work to a staff member?",
    options: [
      "Check responsibility and permission in the authorized system",
      "Treat the suggestion as a final assignment",
      "Send confidential records with the suggestion",
    ],
  },
  analytics: {
    title: "Marketing and recruitment analysis",
    concept:
      "Verify the numerator and denominator of each rate. Compare only matching organizations, periods and definitions.",
    exercise:
      "Calculate conversion for two fictional weeks from lead and qualified-lead counts. Show when a denominator is missing.",
    question: "Can lead-form counts establish campaign expenditure?",
    options: [
      "Yes, assume equal cost per form",
      "Yes, if the week is known",
      "A verified spending source is required",
    ],
  },
  tools: {
    title: "Permission-aware tools",
    concept:
      "Before a proposed tool action, the server checks current identity, organization scope and authority for that action.",
    exercise:
      "Write separate decisions for viewing a report, drafting and sending an external message. Identify the authority needed for each.",
    question: "Does report access authorize the assistant to send a message?",
    options: [
      "Reading authority is enough",
      "Check the separate messaging permission and approval",
      "The assistant can decide its own permissions",
    ],
  },
  automation: {
    title: "Safe automation",
    concept:
      "Validate inputs, handle retries consistently, record failures and include human approval. Use fictional test data.",
    exercise:
      "Map collection, drafting, approval and publication of a daily report. Describe how duplicate requests are handled.",
    question: "How should an external action handle a retry?",
    options: [
      "Match the previous request and prevent duplicates",
      "Always send again",
      "Erase failure and action records",
    ],
  },
  evaluation: {
    title: "Evaluation and monitoring",
    concept:
      "Set acceptance criteria before deployment. Test missing data, expired permissions and service failures.",
    exercise:
      "Define four briefing checks for numerical accuracy, scope, sources and service failure.",
    question: "What happens to a previous report when access is revoked?",
    options: [
      "Keep displaying its summary",
      "Change a counter to show approval",
      "Recheck current authority and block access",
    ],
  },
  capstone: {
    title: "Designing an MD report workflow",
    concept:
      "Use authorized sources, verify the draft, record the MD decision separately and confirm current permission before publication.",
    exercise:
      "Design an MD report and its tests. Include revoked access, retries and incomplete inputs.",
    question: "What evidence is required before publication?",
    options: [
      "A polished draft alone",
      "Verified facts, current permissions and publication approval",
      "An automated suggestion",
    ],
  },
};
