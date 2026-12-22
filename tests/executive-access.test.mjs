import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveExecutive } from "../app/auth/directory.ts";

// Start with one eligible employee and vary individual directory fields in each case.
const email = "boss@example.test";
const employee = {
  employee_code: "0012",
  employee_name: "Test User",
  employee_email: null,
  company_email: null,
  personal_email: email,
  status: { status_name: "Active" },
  role: { role_name: "Admin" },
  position: { position_name: "Chief Sales Officer" },
};

test("only exact executive titles qualify", () => {
  for (const position_name of [
    "CSO",
    "Chief Sales Officer",
    "chief   sales officer",
  ]) {
    assert.ok(
      resolveExecutive(
        [{ ...employee, position: { position_name } }],
        email.toUpperCase(),
      ),
    );
  }
  for (const position_name of [
    "Admin",
    "Chief Sales Officer Assistant",
    "CEO",
    "Chief Executive Officer",
    "",
    null,
  ]) {
    assert.equal(
      resolveExecutive([{ ...employee, position: { position_name } }], email),
      null,
    );
  }
});

test("ambiguous, missing, inactive and mismatched records fail closed", () => {
  const inactive = { ...employee, status: { status_name: "Resigned" } };
  for (const rows of [
    [],
    [employee, inactive],
    [inactive],
    [{ ...employee, status: null }],
    [{ ...employee, position: null }],
  ]) {
    assert.equal(resolveExecutive(rows, email), null);
  }
  assert.equal(resolveExecutive([employee], "other@example.test"), null);
});

test("personal email only qualifies when work emails are absent", () => {
  const workEmail = "work@example.test";
  for (const field of ["employee_email", "company_email"]) {
    const row = { ...employee, [field]: workEmail };
    assert.equal(resolveExecutive([row], email), null);
    assert.ok(resolveExecutive([row], workEmail));
  }
});

test("CSO requires an exact admin role", () => {
  for (const role of [
    null,
    { role_name: null },
    { role_name: "QA" },
    { role_name: "Super Admin" },
  ]) {
    assert.equal(resolveExecutive([{ ...employee, role }], email), null);
  }
  assert.ok(
    resolveExecutive([{ ...employee, role: { role_name: " ADMIN " } }], email),
  );
});

import {
  matchesPassword,
  matchesProof,
  sessionProof,
} from "../app/auth/proof.ts";

test("employee codes are required and password matches exactly including leading zeros", () => {
  for (const employee_code of [null, "", " "]) {
    assert.equal(
      resolveExecutive([{ ...employee, employee_code }], email),
      null,
    );
  }
  // The server needs the code to issue approval, but the browser profile must omit it.
  const { profile, code } = resolveExecutive([employee], email);
  assert.deepEqual(profile, {
    name: "Test User",
    position: "Chief Sales Officer",
  });
  assert.ok(matchesPassword("CTNP-0012", code));
  for (const input of [
    "CTNP-12",
    "ctnp-0012",
    "CTNP-0012 ",
    "CTNP-0013",
    "0012",
  ]) {
    assert.equal(matchesPassword(input, code), false);
  }
});

test("dashboard approval cannot be reused for another session, user, or employee code", (t) => {
  // Restore the caller's signing environment after testing the session binding.
  const previous = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only";
  t.after(() => {
    if (previous === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = previous;
  });
  const proof = sessionProof("session", "user", "0012");
  assert.ok(matchesProof(proof, sessionProof("session", "user", "0012")));
  for (const other of [
    "",
    sessionProof("other", "user", "0012"),
    sessionProof("session", "other", "0012"),
    sessionProof("session", "user", "0013"),
  ]) {
    assert.equal(matchesProof(other, proof), false);
  }
});

import { avatarSources } from "../app/auth/avatar.ts";

test("avatar uses the employee photo before distinct signed-in profile photos", () => {
  const photo = "https://cdn.example.test/profile.jpg";
  const { avatarUrl } = resolveExecutive([{ ...employee, avatar_url: photo }], email);
  const user = {
    id: "test-user",
    user_metadata: { avatar_url: photo, picture: "javascript:alert(1)" },
    identities: [{ identity_data: { picture: "https://example.test/photo" } }],
  };
  const origin = "https://db.example.test";
  const expected = [
    photo,
    "https://example.test/photo",
    origin + "/storage/v1/object/public/avatar/test-user.jpg",
  ];
  assert.deepEqual(avatarSources(avatarUrl, user, origin), expected);
  assert.deepEqual(avatarSources(null, user, origin), expected);
});
