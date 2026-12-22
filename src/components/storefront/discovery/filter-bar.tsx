import type { Category, CustomFieldDefinition } from "@/generated/prisma/client";

export function FilterBar({
  categories,
  customFieldDefs,
  searchParams,
  className,
}: {
  categories: Category[];
  customFieldDefs: CustomFieldDefinition[];
  searchParams: Record<string, string | undefined>;
  className?: string;
}) {
  const selectDefs = customFieldDefs.filter((def) => def.fieldType === "SELECT");

  return (
    <form
      method="get"
      className={
        className ?? "mb-8 flex flex-wrap items-center gap-3 rounded-xl border border-current/10 bg-current/[0.02] p-3"
      }
    >
      <input
        type="text"
        name="q"
        defaultValue={searchParams.q ?? ""}
        placeholder="Search products…"
        className="min-w-40 flex-1 rounded-lg border border-current/15 bg-transparent px-3 py-1.5 text-sm placeholder:opacity-50 focus:outline-none focus:ring-2 focus:ring-(--store-primary)/30"
      />

      {categories.length > 0 && (
        <select
          name="category"
          defaultValue={searchParams.category ?? ""}
          className="rounded-lg border border-current/15 bg-transparent px-3 py-1.5 text-sm"
        >
          <option value="">All categories</option>
          {categories.map((category) => (
            <option key={category.id} value={category.slug}>
              {category.name}
            </option>
          ))}
        </select>
      )}

      {selectDefs.map((def) => (
        <select
          key={def.id}
          name={def.key}
          defaultValue={searchParams[def.key] ?? ""}
          className="rounded-lg border border-current/15 bg-transparent px-3 py-1.5 text-sm"
        >
          <option value="">{def.label}: any</option>
          {def.options.map((option) => (
            <option key={option} value={option}>
              {def.label}: {option}
            </option>
          ))}
        </select>
      ))}

      <input
        type="number"
        name="minPrice"
        min="0"
        defaultValue={searchParams.minPrice ?? ""}
        placeholder="Min ₹"
        className="w-24 rounded-lg border border-current/15 bg-transparent px-2.5 py-1.5 text-sm placeholder:opacity-50"
      />
      <input
        type="number"
        name="maxPrice"
        min="0"
        defaultValue={searchParams.maxPrice ?? ""}
        placeholder="Max ₹"
        className="w-24 rounded-lg border border-current/15 bg-transparent px-2.5 py-1.5 text-sm placeholder:opacity-50"
      />
      <label className="flex items-center gap-1.5 text-xs font-medium">
        <input type="checkbox" name="inStock" value="1" defaultChecked={searchParams.inStock === "1"} />
        In stock
      </label>

      <select
        name="sort"
        defaultValue={searchParams.sort ?? "newest"}
        className="rounded-lg border border-current/15 bg-transparent px-3 py-1.5 text-sm"
      >
        <option value="newest">Newest</option>
        <option value="price-asc">Price: low to high</option>
        <option value="price-desc">Price: high to low</option>
      </select>

      <button
        type="submit"
        className="rounded-lg px-3 py-1.5 text-sm font-semibold text-white"
        style={{ background: "var(--store-primary)" }}
      >
        Apply
      </button>
    </form>
  );
}
