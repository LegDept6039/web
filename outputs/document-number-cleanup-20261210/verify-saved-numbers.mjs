import { readFileSync, writeFileSync } from "node:fs";

// Independent read-only verification after the operator's COMMIT run.
// This script uses only the public publishable key and never sends writes.
const directory = "outputs/document-number-cleanup-20261210/";
const baseline = JSON.parse(readFileSync(directory + "public-preflight.json", "utf8"));
const proposal = JSON.parse(readFileSync(directory + "reviewed-proposal.json", "utf8"));
const url = process.env.SUPABASE_URL?.trim();
const key = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
if (
  new URL(url).hostname !== "vkdlklboooqfcxytzbaq.supabase.co" ||
  !key?.startsWith("sb_publishable_")
) throw new Error("Unexpected public configuration");

try {
  const current = [];
  for (const collection of ["ordinances", "resolutions"]) {
    const parameters = new URLSearchParams({
      select: "id,number,year,office_id,term_id,session_id,archive_path",
      content_scope: "eq.legislative",
      order: "id.asc",
      limit: "1000",
    });
    const response = await fetch(`${url}/rest/v1/${collection}?${parameters}`, {
      headers: { apikey: key, Accept: "application/json", "Cache-Control": "no-cache" },
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error(`Public read HTTP ${response.status}`);
    const records = await response.json();
    if (!Array.isArray(records) || records.length >= 1000)
      throw new Error("Unexpected public read shape or truncation");
    current.push(...records.map(record => ({ collection, ...record })));
  }
  const keyFor = row => `${row.collection}|${row.id}`;
  const currentById = new Map(current.map(row => [keyFor(row), row]));
  const original = [...baseline.candidates, ...baseline.unchanged];
  const originalById = new Map(original.map(row => [keyFor(row), row]));
  const proposalById = new Map(proposal.changes.map(row => [keyFor(row), row]));
  const missing = [], mismatchedNumbers = [], changedReferences = [];
  let verifiedTargets = 0, verifiedUnchangedRecords = 0;
  for (const old of original) {
    const row = currentById.get(keyFor(old));
    if (!row) { missing.push({ collection: old.collection, id: old.id }); continue; }
    const planned = proposalById.get(keyFor(old));
    const expectedNumber = planned?.newNumber ?? old.number;
    if (row.number !== expectedNumber) {
      mismatchedNumbers.push({ collection: old.collection, id: old.id,
        expected: expectedNumber, actual: row.number });
    } else if (planned) verifiedTargets++;
    else verifiedUnchangedRecords++;
    for (const field of ["year", "office_id", "term_id", "session_id", "archive_path"])
      if (row[field] !== old[field]) changedReferences.push({ collection: old.collection,
        id: old.id, field, before: old[field], after: row[field] });
  }
  const remainingMatchingSuffix = current.filter(row =>
    /^[0-9]+-[1-9][0-9]{3}$/.test(row.number) && row.number.slice(-4) === String(row.year),
  ).map(({ collection, id, number, year }) => ({ collection, id, number, year }));
  const totals = Object.fromEntries(["ordinances", "resolutions"].map(collection =>
    [collection, current.filter(row => row.collection === collection).length]));
  const report = {
    fetchedAt: new Date().toISOString(),
    method: "independent anonymous published GET after operator-reported COMMIT; no assistant database writes",
    expectedTargets: proposal.candidateCount, verifiedTargets, verifiedUnchangedRecords,
    beforeTotals: baseline.totals, currentTotals: totals,
    missing, mismatchedNumbers, changedReferences, remainingMatchingSuffix,
    addedPublicRecords: current.filter(row => !originalById.has(keyFor(row))),
    permanentApplyConfirmed: verifiedTargets === proposal.candidateCount &&
      missing.length === 0 && mismatchedNumbers.length === 0 && changedReferences.length === 0,
    protectedFieldsChecked: ["year", "office_id", "term_id", "session_id", "archive_path"],
    widerPreservationEvidence: "operator SQL result asserts complete table snapshots differ only in approved number fields",
    current,
  };
  writeFileSync(directory + "hosted-saved-state.json", JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({ permanentApplyConfirmed: report.permanentApplyConfirmed,
    verifiedTargets, verifiedUnchangedRecords, totals,
    missing: missing.length, incorrectNumbers: mismatchedNumbers.length,
    changedReferences: changedReferences.length, remainingMatchingSuffix: remainingMatchingSuffix.length,
    additionalPublicRecords: report.addedPublicRecords.length }));
  if (!report.permanentApplyConfirmed) process.exitCode = 1;
} catch (error) {
  console.log(JSON.stringify({ error: error.message, code: error.cause?.code }));
  process.exitCode = 1;
}
