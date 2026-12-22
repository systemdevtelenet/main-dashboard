import type { SupabaseClient } from "@supabase/supabase-js";

const emailColumns = [
  "employee_email",
  "company_email",
  "personal_email",
] as const;
type Employee = Record<(typeof emailColumns)[number], string | null> & {
  employee_code: string | null;
  employee_name: string | null;
  avatar_url: string | null;
  role: { role_name: string | null } | null;
  position: { position_name: string | null } | null;
  status: { status_name: string | null } | null;
};

const allowedPositions = new Set(["cso", "chief sales officer"]);

function normalize(value?: string | null) {
  return value?.trim().toLowerCase();
}

export function resolveExecutive(rows: Employee[], verifiedEmail: string) {
  // Check uniqueness before checking status or position, including inactive records.
  if (rows.length !== 1) return null;
  const employee = rows[0];
  const email = normalize(verifiedEmail);
  // Prefer the work address. Personal email is only a fallback if neither work field is set.
  const assignedEmail =
    normalize(employee.employee_email) ||
    normalize(employee.company_email) ||
    normalize(employee.personal_email);
  if (
    !email ||
    !employee.employee_code?.trim() ||
    assignedEmail !== email ||
    normalize(employee.role?.role_name) !== "admin" ||
    normalize(employee.status?.status_name) !== "active"
  )
    return null;
  // Normalize spacing before matching the complete executive title.
  const position = employee.position?.position_name
    ?.trim()
    .replace(/\s+/g, " ");
  if (!position || !allowedPositions.has(position.toLowerCase())) return null;
  return {
    profile: { name: employee.employee_name?.trim() || position, position },
    code: employee.employee_code.trim(),
    avatarUrl: employee.avatar_url,
  };
}

export async function lookupExecutive(
  directory: SupabaseClient,
  verifiedEmail: string,
) {
  // Escape regex metacharacters, then quote the literal for PostgREST's OR grammar.
  const literal = verifiedEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = JSON.stringify(`^[[:space:]]*${literal}[[:space:]]*$`);
  // Two matches are enough to establish ambiguity across the three email columns.
  const { data, error } = await directory
    .from("employees")
    .select(
      "employee_email,company_email,personal_email,employee_name,employee_code,avatar_url,role:role_id(role_name),position:position_id(position_name),status:status_id(status_name)",
    )
    .or(emailColumns.map((column) => `${column}.imatch.${pattern}`).join(","))
    .limit(2)
    .returns<Employee[]>();
  return error || !data ? null : resolveExecutive(data, verifiedEmail);
}
