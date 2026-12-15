import { randomUUID } from "node:crypto";

export const newId = () => randomUUID().replace(/-/g, "").slice(0, 16);
