import { z } from "zod";

export const bufferEditsSchema = z
  .array(
    z.object({
      offset: z.number().int().nonnegative(),
      length: z.number().int().nonnegative(),
      text: z.string(),
    }),
  )
  .min(1);

export type BufferEdits = z.infer<typeof bufferEditsSchema>;

export type BufferChange =
  | { kind: "snapshot"; content: string }
  | { kind: "edits"; edits: BufferEdits };

/** Monaco reports UTF-16 edits in descending order, against the same base buffer. */
export function applyBufferChange(content: string, change: BufferChange): string | null {
  if (change.kind === "snapshot") return change.content;
  let end = content.length;
  let suffix = "";
  for (const edit of change.edits) {
    const after = edit.offset + edit.length;
    if (after > end) return null;
    suffix = edit.text + content.slice(after, end) + suffix;
    end = edit.offset;
  }
  return content.slice(0, end) + suffix;
}
