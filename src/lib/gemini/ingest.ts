import { type Content, type Part } from "@google/genai";
import { getAiClient, generateJson } from "./client";

export interface ExtractedSection {
  title: string;
  content: string;
}

export interface IngestionResult {
  sections: ExtractedSection[];
  markdown: string;
  model: string;
}

const SECTION_SCHEMA = {
  type: "object",
  properties: {
    sections: {
      type: "array",
      description: "Ordered logical study sections extracted from the source material.",
      items: {
        type: "object",
        properties: {
          title: { type: "string", description: "Clear, concise section heading in the source's language." },
          content: {
            type: "string",
            description:
              "Clean Markdown content for this section. Use $...$ for inline LaTeX and $$...$$ for display equations. Describe diagrams and charts clearly.",
          },
        },
        required: ["title", "content"],
      },
    },
  },
  required: ["sections"],
};

const INGEST_SYSTEM_PROMPT = `You are a study-material extractor for an AI tutor.
Your job is to convert the uploaded document, image, handwritten note, or raw text into clean, faithful, sectioned Markdown for studying.

Rules:
- Preserve the original language of the source (English, Thai, or mixed Thai + English technical terms).
- Do NOT omit important facts, definitions, formulas, theorems, examples, or steps.
- Convert ALL mathematical and scientific formulas into valid KaTeX LaTeX: $...$ inline and $$...$$ for block equations.
- For any diagram, chart, table, or figure, write a clear text description (and Markdown table when appropriate) so a tutor can reference it later.
- Break the content into logical sections (typically 2 to 12 sections depending on length). Each section should have a descriptive heading and self-contained Markdown body.
- Do NOT add fluff or meta-commentary; return only the structured JSON.`;

/** Split markdown text locally if it already has clear headings and is short plain text. */
function tryLocalMarkdownSplit(name: string, text: string): ExtractedSection[] | null {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const headingMatches = [...trimmed.matchAll(/^#{1,3}\s+(.+)$/gm)];
  if (headingMatches.length < 2) return null;

  const sections: ExtractedSection[] = [];
  const firstIdx = headingMatches[0].index ?? 0;
  if (firstIdx > 20) {
    sections.push({ title: name, content: trimmed.slice(0, firstIdx).trim() });
  }
  for (let i = 0; i < headingMatches.length; i++) {
    const start = (headingMatches[i].index ?? 0) + headingMatches[i][0].length;
    const end = i + 1 < headingMatches.length ? (headingMatches[i + 1].index ?? trimmed.length) : trimmed.length;
    const body = trimmed.slice(start, end).trim();
    if (body) {
      sections.push({ title: headingMatches[i][1].trim(), content: body });
    }
  }
  return sections.length > 0 ? sections : null;
}

export function sectionsToMarkdown(sections: ExtractedSection[]): string {
  return sections.map((s) => `## ${s.title}\n\n${s.content.trim()}`).join("\n\n");
}

export async function ingestTextSource(name: string, text: string): Promise<IngestionResult> {
  const clean = text.trim();
  if (!clean) throw new Error("Source text is empty");

  // If the user already pasted well-structured Markdown with headings, skip an API call!
  const local = tryLocalMarkdownSplit(name, clean);
  if (local && clean.length < 40_000) {
    return { sections: local, markdown: sectionsToMarkdown(local), model: "local" };
  }

  // Short plain text (< 800 chars): single section without unnecessary latency
  if (clean.length < 800) {
    const sections = [{ title: name, content: clean }];
    return { sections, markdown: sectionsToMarkdown(sections), model: "local" };
  }

  const contents: Content[] = [
    {
      role: "user",
      parts: [{ text: `Source title: ${name}\n\nExtract and organize the following study notes into sections:\n\n${clean.slice(0, 120_000)}` }],
    },
  ];

  const { data, model } = await generateJson<{ sections: ExtractedSection[] }>({
    tier: "fast",
    thinking: "low",
    contents,
    schema: SECTION_SCHEMA,
    config: { systemInstruction: INGEST_SYSTEM_PROMPT },
  });

  const sections = (data.sections || []).filter((s) => s.title && s.content);
  if (!sections.length) {
    const fallback = [{ title: name, content: clean }];
    return { sections: fallback, markdown: sectionsToMarkdown(fallback), model };
  }
  return { sections, markdown: sectionsToMarkdown(sections), model };
}

export async function ingestBinarySource(opts: {
  name: string;
  mime: string;
  buffer: Buffer;
}): Promise<IngestionResult> {
  const { name, mime, buffer } = opts;

  // Plain text or markdown files uploaded as files
  if (mime.startsWith("text/") || /\.(md|txt|csv)$/i.test(name)) {
    return ingestTextSource(name, buffer.toString("utf-8"));
  }

  let filePart: Part;
  let uploadedFileName: string | null = null;

  // Use inline base64 for files <= 10 MB; use Gemini Files API for larger PDFs
  if (buffer.byteLength <= 10 * 1024 * 1024) {
    filePart = {
      inlineData: {
        mimeType: mime || "application/pdf",
        data: buffer.toString("base64"),
      },
    };
  } else {
    const { client } = await getAiClient();
    const blob = new Blob([new Uint8Array(buffer)], { type: mime || "application/pdf" });
    const uploaded = await client.files.upload({
      file: blob,
      config: { mimeType: mime || "application/pdf", displayName: name },
    });
    uploadedFileName = uploaded.name ?? null;
    if (!uploaded.uri) throw new Error("Gemini file upload returned no URI");
    filePart = {
      fileData: {
        fileUri: uploaded.uri,
        mimeType: uploaded.mimeType || mime || "application/pdf",
      },
    };
  }

  try {
    const contents: Content[] = [
      {
        role: "user",
        parts: [
          filePart,
          {
            text: `Source file: ${name}\nExtract all study content, equations, definitions, examples, and diagram descriptions into structured Markdown sections.`,
          },
        ],
      },
    ];

    const { data, model } = await generateJson<{ sections: ExtractedSection[] }>({
      tier: "fast",
      thinking: "low",
      contents,
      schema: SECTION_SCHEMA,
      config: { systemInstruction: INGEST_SYSTEM_PROMPT },
      timeoutMs: 120_000,
    });

    const sections = (data.sections || []).filter((s) => s.title && s.content);
    if (!sections.length) throw new Error("Could not extract any study content from this file.");
    return { sections, markdown: sectionsToMarkdown(sections), model };
  } finally {
    if (uploadedFileName) {
      await getAiClient()
        .then(({ client }) => client.files.delete({ name: uploadedFileName! }))
        .catch(() => {});
    }
  }
}
