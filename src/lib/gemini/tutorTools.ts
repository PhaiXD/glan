import { Type, type FunctionDeclaration } from "@google/genai";

export const WHITEBOARD_DRAW_DECLARATION: FunctionDeclaration = {
  name: "whiteboard_draw",
  description:
    "Draw diagrams, formulas, flowcharts, labels, or function plots on the shared whiteboard to visually explain the concept. Use a 12x8 grid coordinate system where x is 0..12 (left to right) and y is 0..8 (top to bottom).",
  parameters: {
    type: Type.OBJECT,
    properties: {
      actions: {
        type: Type.ARRAY,
        description: "Ordered list of drawing actions to animate onto the whiteboard.",
        items: {
          type: Type.OBJECT,
          properties: {
            type: {
              type: Type.STRING,
              enum: ["clear", "text", "rect", "ellipse", "arrow", "line", "formula", "plot", "highlight", "erase"],
              description: "Drawing primitive.",
            },
            id: { type: Type.STRING, description: "Optional stable ID so later arrows/highlight/erase can reference this element." },
            x: { type: Type.NUMBER, description: "Grid X coordinate (0 to 12)." },
            y: { type: Type.NUMBER, description: "Grid Y coordinate (0 to 8)." },
            w: { type: Type.NUMBER, description: "Grid width (e.g. 2.5)." },
            h: { type: Type.NUMBER, description: "Grid height (e.g. 1.2)." },
            x2: { type: Type.NUMBER, description: "End X for line/arrow when not using from/to IDs." },
            y2: { type: Type.NUMBER, description: "End Y for line/arrow when not using from/to IDs." },
            text: { type: Type.STRING, description: "Text content for text, rect, or ellipse." },
            latex: { type: Type.STRING, description: "LaTeX math expression (without $ delimiters) for type='formula'." },
            label: { type: Type.STRING, description: "Optional label along an arrow." },
            from: { type: Type.STRING, description: "Source element ID for type='arrow'." },
            to: { type: Type.STRING, description: "Target element ID for type='arrow'." },
            color: { type: Type.STRING, description: "Stroke/text color hex (e.g. '#0b57d0', '#188038', '#c5221f', '#1f1f1f')." },
            bg: { type: Type.STRING, description: "Fill color hex for rect/ellipse (e.g. '#e8f0fe', '#e6f4ea', '#fef7e0')." },
            expr: { type: Type.STRING, description: "JavaScript-safe math expression in x for type='plot', e.g. 'x*x - 2*x + 1' or 'sin(x)'." },
            xMin: { type: Type.NUMBER, description: "Min x for plot (default -5)." },
            xMax: { type: Type.NUMBER, description: "Max x for plot (default 5)." },
            targetId: { type: Type.STRING, description: "Element ID for highlight or erase." },
          },
          required: ["type"],
        },
      },
    },
    required: ["actions"],
  },
};

export const ASK_CHECK_QUESTION_DECLARATION: FunctionDeclaration = {
  name: "ask_check_question",
  description:
    "Pose an active-recall check question or whiteboard task to verify the student truly understands the current checkpoint. The expectedAnswer and rubric are kept strictly hidden on the server for independent grading.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      question: {
        type: Type.STRING,
        description: "Clear, focused question or problem shown to the student (may contain $LaTeX$).",
      },
      expectedAnswer: {
        type: Type.STRING,
        description: "HIDDEN from student. The concise correct answer, key formula, or required conclusion.",
      },
      rubric: {
        type: Type.STRING,
        description: "HIDDEN from student. Specific grading criteria stating what makes an answer pass vs partial vs fail.",
      },
      mode: {
        type: Type.STRING,
        enum: ["text", "whiteboard"],
        description: "Use 'whiteboard' if the student should sketch, derive, or draw their answer on the whiteboard; otherwise 'text'.",
      },
    },
    required: ["question", "expectedAnswer", "rubric", "mode"],
  },
};
