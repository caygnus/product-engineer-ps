const memories = require("./fixtures/memories.json");
const queries = require("./fixtures/queries.json");

const { retrieveRelevantMemories } = require("./src/memories/memory-engine");

let passed = 0;
let failed = 0;

console.log("\nTrustworthy Memory - Deterministic Benchmark");
console.log(`Memories: ${memories.length}`);
console.log(`Queries: ${queries.length}\n`);

for (const benchmarkQuery of queries) {
  const results = retrieveRelevantMemories(
    memories,
    benchmarkQuery.query,
    benchmarkQuery.limit,
  );

  const returnedIds = results.map((result) => result.memory.memoryId);

  const includedCorrectly = benchmarkQuery.expectedInclude.every((id) =>
    returnedIds.includes(id),
  );

  const excludedCorrectly = benchmarkQuery.expectedExclude.every(
    (id) => !returnedIds.includes(id),
  );

  const success = includedCorrectly && excludedCorrectly;

  if (success) {
    passed += 1;
  } else {
    failed += 1;
  }

  console.log(`${success ? "PASS" : "FAIL"} ${benchmarkQuery.id}`);

  console.log(`  Query: ${benchmarkQuery.query}`);

  console.log(
    `  Returned: ${returnedIds.length > 0 ? returnedIds.join(", ") : "none"}`,
  );

  console.log(
    `  Expected include: ${
      benchmarkQuery.expectedInclude.length > 0
        ? benchmarkQuery.expectedInclude.join(", ")
        : "none"
    }`,
  );

  console.log(
    `  Expected exclude: ${
      benchmarkQuery.expectedExclude.length > 0
        ? benchmarkQuery.expectedExclude.join(", ")
        : "none"
    }`,
  );

  if (results.length > 0) {
    console.log("  Evidence:");

    for (const result of results) {
      console.log(
        `    ${result.memory.memoryId}: score=${result.evidence.score}, terms=${result.evidence.matchedTerms.join(
          ",",
        )}`,
      );
    }
  }

  console.log("");
}

console.log("Benchmark Summary");
console.log(`Passed: ${passed}/${queries.length}`);
console.log(`Failed: ${failed}/${queries.length}`);

if (failed > 0) {
  process.exitCode = 1;
} else {
  console.log("\nAll benchmark queries passed.");
}
