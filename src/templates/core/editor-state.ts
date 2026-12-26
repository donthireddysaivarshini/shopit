import type { SectionInstance } from "./types";

export function reorderSections(
  sections: SectionInstance[],
  fromIndex: number,
  toIndex: number
): SectionInstance[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= sections.length ||
    toIndex >= sections.length ||
    fromIndex === toIndex
  ) {
    return sections.slice();
  }
  const next = sections.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function toggleSectionEnabled(
  sections: SectionInstance[],
  sectionId: string,
  enabled: boolean
): SectionInstance[] {
  return sections.map((section) =>
    section.id === sectionId ? { ...section, enabled } : section
  );
}

export function detectDraftConflict(
  clientRevision: number,
  serverRevision: number
): { hasConflict: boolean; nextRevision: number } {
  if (clientRevision !== serverRevision) {
    return { hasConflict: true, nextRevision: serverRevision };
  }
  return { hasConflict: false, nextRevision: serverRevision + 1 };
}

export type FlatMenuItem = {
  id: string;
  parentId: string | null;
  label: string;
  url: string;
  sortOrder: number;
};

export type MenuTreeNode = FlatMenuItem & {
  children: MenuTreeNode[];
};

/**
 * Builds a deterministic hierarchical menu tree with cycle prevention so malformed
 * parentId pointers can never trigger infinite recursion.
 */
export function buildMenuTree(items: FlatMenuItem[], maxDepth = 3): MenuTreeNode[] {
  const byParent = new Map<string | null, FlatMenuItem[]>();
  const validIds = new Set(items.map((item) => item.id));

  for (const item of items) {
    const normalizedParent =
      item.parentId && validIds.has(item.parentId) && item.parentId !== item.id
        ? item.parentId
        : null;
    const list = byParent.get(normalizedParent) ?? [];
    list.push(item);
    byParent.set(normalizedParent, list);
  }

  for (const list of byParent.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder);
  }

  const visited = new Set<string>();

  function build(parentId: string | null, depth: number): MenuTreeNode[] {
    if (depth >= maxDepth) return [];
    const list = byParent.get(parentId) ?? [];
    const nodes: MenuTreeNode[] = [];
    for (const item of list) {
      if (visited.has(item.id)) continue;
      visited.add(item.id);
      nodes.push({ ...item, children: build(item.id, depth + 1) });
    }
    return nodes;
  }

  return build(null, 0);
}
