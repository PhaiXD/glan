import { type Content } from "@google/genai";
import { generateJson } from "./client";
import type { TutorLanguage } from "@/lib/types";

export interface DiagnosticProfile {
  score: number;
  total: number;
  masteredTopics: string[];
  weakTopics: string[];
  details?: { topic: string; difficulty: string; correct: boolean; unsure: boolean }[];
}

export interface GeneratedSyllabus {
  suggestedTitle: string;
  modules: {
    title: string;
    summary: string;
    checkpoints: {
      title: string;
      objective: string;
      keyPoints: string[];
      sectionIds: string[];
      masteryCriteria: string;
      preMastered?: boolean;
    }[];
  }[];
}

const SYLLABUS_SCHEMA = {
  type: "object",
  properties: {
    suggestedTitle: {
      type: "string",
      description: "A concise notebook title summarizing the uploaded sources (3-7 words).",
    },
    modules: {
      type: "array",
      description: "2 to 5 logical modules ordered from foundational to advanced.",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          summary: { type: "string" },
          checkpoints: {
            type: "array",
            description: "2 to 4 bite-sized sequential learning checkpoints per module.",
            items: {
              type: "object",
              properties: {
                title: { type: "string", description: "Short concept name (2-6 words)." },
                objective: {
                  type: "string",
                  description: "Clear 1-sentence learning objective stating what the student will be able to do.",
                },
                keyPoints: {
                  type: "array",
                  items: { type: "string" },
                  description: "2 to 4 concrete facts, formulas, or ideas covered in this single checkpoint.",
                },
                sectionIds: {
                  type: "array",
                  items: { type: "string" },
                  description: "Relevant section IDs from the provided sources.",
                },
                masteryCriteria: {
                  type: "string",
                  description:
                    "Hidden grading rubric describing specifically what the student must explain, solve, or draw to prove mastery of this checkpoint.",
                },
                preMastered: {
                  type: "boolean",
                  description:
                    "Set true ONLY if a diagnostic pre-test was provided and the student clearly demonstrated mastery of this exact foundational concept already. Otherwise false.",
                },
              },
              required: ["title", "objective", "keyPoints", "sectionIds", "masteryCriteria"],
            },
          },
        },
        required: ["title", "summary", "checkpoints"],
      },
    },
  },
  required: ["suggestedTitle", "modules"],
};

export async function generateSyllabus(opts: {
  language: TutorLanguage;
  sections: { id: string; sourceName: string; title: string; content: string }[];
  diagnostic?: DiagnosticProfile;
}): Promise<{ syllabus: GeneratedSyllabus; model: string }> {
  const { language, sections, diagnostic } = opts;
  if (sections.length === 0) {
    throw new Error("No ready source sections to build a roadmap from.");
  }

  const langRule =
    language === "th"
      ? "Write all titles, summaries, objectives, keyPoints, and masteryCriteria in natural Thai. Keep standard English technical/STEM terms in parentheses when helpful (e.g., กฎลูกโซ่ (Chain Rule))."
      : "Write all titles, summaries, objectives, keyPoints, and masteryCriteria in clear, concise English.";

  // Compactly pack source sections within a generous context budget
  const packed = sections
    .map(
      (s) =>
        `### [SECTION_ID: ${s.id}] (${s.sourceName}) — ${s.title}\n${s.content.slice(0, 6000)}`,
    )
    .join("\n\n---\n\n")
    .slice(0, 120_000);

  const diagnosticInstruction = diagnostic
    ? `\n\nADAPTIVE DIAGNOSTIC PRE-TEST RESULTS (${diagnostic.score}/${diagnostic.total} correct):
- Topics the learner ALREADY understands: ${diagnostic.masteredTopics.length > 0 ? diagnostic.masteredTopics.join(", ") : "(none yet)"}
- Topics the learner NEEDS TO LEARN / STRUGGLED WITH: ${diagnostic.weakTopics.length > 0 ? diagnostic.weakTopics.join(", ") : "(none — ready for deeper mastery & edge cases)"}
How to adapt the roadmap:
- For foundational checkpoints whose concept is clearly covered by the already-understood topics above, set \`preMastered: true\` so the learner can jump right past basics they already know (while keeping them in the roadmap for reference).
- NEVER mark every checkpoint \`preMastered: true\` — keep at least 2 unmastered checkpoints focused on deeper understanding, weak topics, or advanced applications!
- Break weak / unfamiliar topics into smaller, extra-clear sequential checkpoints.`
    : "";

  const systemInstruction = `You are a master curriculum designer for a Socratic tutoring system (like Astra AI).
Break the student's study sources into a clear, sequential Learning Roadmap made of Modules and small, atomic Checkpoints.

Rules:
- Each checkpoint must teach ONE small, focused concept so the learner never feels overwhelmed.
- Order strictly from fundamentals/prerequisites to advanced applications.
- Total checkpoints across all modules should match the breadth of the material: usually 4 to 12 checkpoints (minimum 2 for very short notes, max 15 for large documents).
- Every checkpoint MUST reference at least one valid [SECTION_ID] from the input in its sectionIds array.
- Every checkpoint MUST have a specific, verifiable masteryCriteria rubric (e.g., "Student can state the formula, identify u and g(x) in a composite function, and compute the derivative of a new example without hints").
- ${langRule}${diagnosticInstruction}`;

  const contents: Content[] = [
    {
      role: "user",
      parts: [{ text: `Build a step-by-step learning roadmap from these study sources:\n\n${packed}` }],
    },
  ];

  const { data, model } = await generateJson<GeneratedSyllabus>({
    tier: "syllabus",
    thinking: "high",
    contents,
    schema: SYLLABUS_SCHEMA,
    config: { systemInstruction },
    timeoutMs: 45_000,
  });

  const validIds = new Set(sections.map((s) => s.id));
  const fallbackId = sections[0].id;

  const cleanedModules = (data.modules || [])
    .filter((m) => m.title && Array.isArray(m.checkpoints) && m.checkpoints.length > 0)
    .map((m) => ({
      title: m.title.trim(),
      summary: (m.summary || "").trim(),
      checkpoints: m.checkpoints
        .filter((c) => c.title && c.objective)
        .map((c) => {
          const refs = (c.sectionIds || []).filter((id) => validIds.has(id));
          return {
            title: c.title.trim(),
            objective: c.objective.trim(),
            keyPoints: (c.keyPoints || []).slice(0, 6).map((k) => String(k).trim()).filter(Boolean),
            sectionIds: refs.length > 0 ? refs : [fallbackId],
            masteryCriteria: (c.masteryCriteria || c.objective).trim(),
            preMastered: Boolean(diagnostic && c.preMastered),
          };
        }),
    }))
    .filter((m) => m.checkpoints.length > 0);

  if (cleanedModules.length === 0) {
    throw new Error("Could not generate roadmap checkpoints from these sources.");
  }

  return {
    syllabus: {
      suggestedTitle: (data.suggestedTitle || "").trim(),
      modules: cleanedModules,
    },
    model,
  };
}
