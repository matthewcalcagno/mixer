import type { ExplorerDirectory, ExplorerEntry } from "@/stores/session-store";
import type { SortOption } from "@/stores/panel-store/state";

const RESTORE_CONCURRENCY = 8;
const nameCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export interface ExplorerTreeRow {
  entry: ExplorerEntry;
  depth: number;
}

interface FlattenExplorerTreeInput {
  directories: ReadonlyMap<string, ExplorerDirectory>;
  expandedPaths: ReadonlySet<string>;
  sortOption: SortOption;
}

interface RestoreExpandedDirectoriesInput {
  rootDirectory: ExplorerDirectory;
  persistedExpandedPaths: ReadonlySet<string>;
  requestDirectoryListing: (path: string) => Promise<ExplorerDirectory | null>;
}

interface SetExpandedDirectoryPathInput {
  currentExpandedPaths: readonly string[];
  directoryPath: string;
  expanded: boolean;
}

export function flattenExplorerTree({
  directories,
  expandedPaths,
  sortOption,
}: FlattenExplorerTreeInput): ExplorerTreeRow[] {
  const root = directories.get(".");
  if (!root) {
    return [];
  }

  const rows: ExplorerTreeRow[] = [];
  const pending = rowsForDirectory(root, 0, sortOption).toReversed();

  while (pending.length > 0) {
    const row = pending.pop();
    if (!row) {
      break;
    }
    rows.push(row);

    const entry = row.entry;
    if (entry.kind !== "directory" || !expandedPaths.has(entry.path)) {
      continue;
    }
    const childDirectory = directories.get(entry.path);
    if (!childDirectory) {
      continue;
    }
    const childRows = rowsForDirectory(childDirectory, row.depth + 1, sortOption);
    for (let index = childRows.length - 1; index >= 0; index -= 1) {
      pending.push(childRows[index]);
    }
  }

  return rows;
}

export async function restoreExpandedDirectories({
  rootDirectory,
  persistedExpandedPaths,
  requestDirectoryListing,
}: RestoreExpandedDirectoriesInput): Promise<string[]> {
  const restoredPaths = ["."];
  const restoredPathSet = new Set(restoredPaths);
  let parentDirectories = [rootDirectory];

  while (parentDirectories.length > 0) {
    const pathsToRequest: string[] = [];
    for (const directory of parentDirectories) {
      for (const entry of directory.entries) {
        const isPersistedExpandedDirectory =
          entry.kind === "directory" && persistedExpandedPaths.has(entry.path);
        if (isPersistedExpandedDirectory && !restoredPathSet.has(entry.path)) {
          pathsToRequest.push(entry.path);
          restoredPathSet.add(entry.path);
        }
      }
    }
    if (pathsToRequest.length === 0) {
      break;
    }

    parentDirectories = [];
    for (let offset = 0; offset < pathsToRequest.length; offset += RESTORE_CONCURRENCY) {
      const requestedDirectories = await Promise.all(
        pathsToRequest.slice(offset, offset + RESTORE_CONCURRENCY).map(requestDirectoryListing),
      );
      for (const directory of requestedDirectories) {
        if (!directory) continue;
        restoredPaths.push(directory.path);
        parentDirectories.push(directory);
      }
    }
  }

  return restoredPaths;
}

export function setExpandedDirectoryPath({
  currentExpandedPaths,
  directoryPath,
  expanded,
}: SetExpandedDirectoryPathInput): string[] {
  const nextPaths = new Set(currentExpandedPaths);
  if (expanded) {
    nextPaths.add(directoryPath);
  } else {
    nextPaths.delete(directoryPath);
  }
  return Array.from(nextPaths);
}

const sortedDirectoryEntries = new WeakMap<ExplorerDirectory, Map<string, ExplorerEntry[]>>();

function rowsForDirectory(
  directory: ExplorerDirectory,
  depth: number,
  sortOption: SortOption,
): ExplorerTreeRow[] {
  let variants = sortedDirectoryEntries.get(directory);
  if (!variants) {
    variants = new Map();
    sortedDirectoryEntries.set(directory, variants);
  }
  let sortedEntries = variants.get(sortOption);
  if (!sortedEntries) {
    sortedEntries = sortExplorerEntries(directory.entries, sortOption);
    variants.set(sortOption, sortedEntries);
  }
  return sortedEntries.map((entry) => ({ entry, depth }));
}

function sortExplorerEntries(entries: ExplorerEntry[], sortOption: SortOption): ExplorerEntry[] {
  const sorted = [...entries];
  sorted.sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === "directory" ? -1 : 1;
    }
    switch (sortOption) {
      case "name":
        return nameCollator.compare(a.name, b.name) || a.name.localeCompare(b.name);
      case "modified":
        return new Date(b.modifiedAt).getTime() - new Date(a.modifiedAt).getTime();
      case "size":
        return b.size - a.size;
    }
  });
  return sorted;
}

/** Load and expand the path to a directory selected outside the tree. */
export async function revealExplorerDirectory(input: {
  directoryPath: string;
  requestDirectoryListing: (path: string) => Promise<ExplorerDirectory | null>;
  expandPaths: (paths: string[]) => void;
}): Promise<void> {
  const paths = ["."];
  if (input.directoryPath !== ".") {
    const segments = input.directoryPath.split("/").filter(Boolean);
    for (let length = 1; length <= segments.length; length += 1) {
      paths.push(segments.slice(0, length).join("/"));
    }
  }
  for (const path of paths) {
    if (!(await input.requestDirectoryListing(path))) return;
  }
  input.expandPaths(paths);
}
