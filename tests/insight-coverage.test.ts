import test from "node:test";
import assert from "node:assert/strict";
import { coverageSummary } from "../app/insight-coverage";

test("coverage summarizes each affected area once", () => {
  // Mix source-level and metric-level messages to check grouping, including overlapping attendance terms.
  const warnings = [
    "Attendance rate · missing data",
    "Unmapped trainee attendance codes were excluded.",
    "250 employee records lack hire dates. Historical workforce comparisons are limited.",
    "Intraday QA · missing data",
    "Okay share · missing data",
    "Account departures · missing data",
    "Trainee attendance · missing data",
  ];
  assert.equal(
    coverageSummary(warnings),
    "Data gaps limited the review of attendance, training, workforce, QA, and operations.",
  );
});

test("coverage stays concise with unknown sources, a single area or no gaps", () => {
  assert.equal(coverageSummary([]), "");
  assert.equal(
    coverageSummary(["Unknown source"]),
    "Some data could not be verified.",
  );
  assert.equal(
    coverageSummary(["Trainee attendance · missing data"]),
    "Data gaps limited the review of training.",
  );
});
