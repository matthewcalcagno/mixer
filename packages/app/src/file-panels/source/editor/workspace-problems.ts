import { z } from "zod";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { WorkspaceDocuments } from "./documents";

const report = z.object({
  diagnostics: z.array(
    z.object({
      message: z.string(),
      severity: z.literal([1, 2, 3, 4]).default(1),
      source: z.string().optional(),
      code: z.union([z.string(), z.number()]).optional(),
      range: z.object({
        start: z.object({
          line: z.number().int().nonnegative(),
          character: z.number().int().nonnegative(),
        }),
      }),
    }),
  ),
});

export type WorkspaceProblem = z.infer<typeof report>["diagnostics"][number];
export interface ProblemReport {
  owner: string;
  path: string;
  problems: WorkspaceProblem[];
}

const stores = new WeakMap<WorkspaceDocuments, StoreApi<ProblemReport[]>>();

export function workspaceProblems(documents: WorkspaceDocuments) {
  let store = stores.get(documents);
  if (!store) {
    store = createStore<ProblemReport[]>(() => []);
    stores.set(documents, store);
  }
  return store;
}

export function publishWorkspaceProblems(
  documents: WorkspaceDocuments,
  owner: string,
  path: string,
  params: unknown,
) {
  const parsed = report.safeParse(params);
  const problems = parsed.success ? parsed.data.diagnostics : [];
  workspaceProblems(documents).setState((current) => {
    const remaining = current.filter((entry) => entry.owner !== owner || entry.path !== path);
    if (problems.length) return [...remaining, { owner, path, problems }];
    return remaining.length === current.length ? current : remaining;
  }, true);
}

export function clearWorkspaceProblems(documents: WorkspaceDocuments, owner: string) {
  workspaceProblems(documents).setState(
    (current) => current.filter((entry) => entry.owner !== owner),
    true,
  );
}
