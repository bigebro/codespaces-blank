/** Шинэ багана/хүснэгт dev дээр миграци хийгээгүй үед алдааг ялгана. */

export function isMissingSchemaError(error: { message?: string; code?: string; details?: string } | null | undefined) {
  if (!error) return false;
  const code = String(error.code || "");
  const text = `${error.message || ""} ${error.details || ""}`;
  return (
    code === "42703" ||
    code === "42P01" ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    /does not exist/i.test(text) ||
    /schema cache/i.test(text) ||
    /could not find the .* column/i.test(text) ||
    /could not find the table/i.test(text)
  );
}

export function withoutCountMethodFields<T extends Record<string, unknown>>(rows: T[]) {
  return rows.map((row) => {
    const next = { ...row };
    delete next.count_method;
    delete next.count_detail;
    return next;
  });
}

/** PostgREST fills missing keys with null in a mixed batch insert, which breaks NOT NULL count_detail. */
export function withDefaultCountDetail<T extends Record<string, unknown>>(rows: T[]) {
  return rows.map((row) => {
    const detail = row.count_detail;
    return {
      ...row,
      count_detail: detail && typeof detail === "object" ? detail : {},
    };
  });
}
