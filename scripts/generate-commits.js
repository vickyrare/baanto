const { execFileSync } = require("node:child_process");
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { dirname, join } = require("node:path");

const outputPath = join(process.cwd(), "src", "generated", "commits.json");

function getCommitEntries() {
  const output = execFileSync(
    "git",
    ["log", "--all", "--date=iso-strict", "--pretty=format:%H%x09%ad%x09%an%x09%s"],
    {
      cwd: process.cwd(),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    }
  );

  return output
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [hash = "", datetime = "", committer = "", ...messageParts] = line.split("\t");
      return {
        hash,
        datetime,
        committer,
        message: messageParts.join("\t")
      };
    })
    .filter((entry) => entry.hash && entry.datetime && entry.committer && entry.message);
}

function readExistingCommits() {
  if (!existsSync(outputPath)) {
    return [];
  }

  try {
    const parsed = JSON.parse(readFileSync(outputPath, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

try {
  const commits = getCommitEntries();
  const existingCommits = readExistingCommits();

  if (existingCommits.length > commits.length) {
    console.log(
      `Keeping existing commit snapshot with ${existingCommits.length} commits; git only exposed ${commits.length}`
    );
    process.exit(0);
  }

  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(`${outputPath}`, `${JSON.stringify(commits, null, 2)}\n`);
  console.log(`Generated ${commits.length} commits in src/generated/commits.json`);
} catch {
  if (!existsSync(outputPath)) {
    mkdirSync(dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, "[]\n");
  }

  console.log("Git history unavailable; using existing src/generated/commits.json");
}
