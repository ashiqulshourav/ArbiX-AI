import { expect, it } from "vitest";
import { readForwardReviewLedger, reviewCases } from "./forward-evidence-review.js";

const caseId = "a".repeat(64);
const evidenceHash = "b".repeat(64);
const instrumentId = "binance:spot:BTCUSDT";
const report = { version: 1, interval: "1m", instrumentId, evidenceClass: "isolated-forward-shadow-simulation",
  cases: [{ id: caseId, evidenceHash, instrumentId, net: "0.1", paperEvidenceEligible: false }] };
const decision = { caseId, evidenceHash, decision: "supporting-only", reviewer: "Reviewer", reason: "Depth-backed estimate.", at: 1 };

it("retains a pending or independently reviewed shadow case without granting forward paper credit", () => {
  expect(reviewCases(report, [])[0]).toMatchObject({ review: null, paperEvidenceEligible: false });
  const entries = readForwardReviewLedger({ version: 1, decisions: [decision] });
  expect(reviewCases(report, entries)[0]).toMatchObject({ review: decision, paperEvidenceEligible: false });
  const other = readForwardReviewLedger({ version: 1, decisions: [{ ...decision, evidenceHash: "f".repeat(64) }] });
  expect(() => reviewCases(report, other)).toThrow(/fingerprint/);
  expect(() => readForwardReviewLedger({ version: 1, decisions: [decision, decision] })).toThrow(/duplicate/);
  expect(() => readForwardReviewLedger({ version: 1, decisions: [{ ...decision, decision: "paper-credit" }] })).toThrow(/Invalid/);
  expect(() => reviewCases({ ...report, cases: [{ ...report.cases[0], paperEvidenceEligible: true }] }, entries)).toThrow(/Invalid/);
});
