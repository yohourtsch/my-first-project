const fs = require("fs");
const path = require("path");

const projectRoot = path.resolve(__dirname, "..");
const requiredFiles = [
  "package.json",
  "server.js",
  "index.html",
  "deploy-linglong.sh",
];

function checkFile(relativePath) {
  const absolutePath = path.join(projectRoot, relativePath);
  const exists = fs.existsSync(absolutePath);
  return {
    file: relativePath,
    exists,
  };
}

function run() {
  console.log("Project health check");
  console.log(`Root: ${projectRoot}`);
  console.log("");

  const results = requiredFiles.map(checkFile);
  let missingCount = 0;

  for (const result of results) {
    const marker = result.exists ? "[OK]" : "[MISS]";
    if (!result.exists) {
      missingCount += 1;
    }
    console.log(`${marker} ${result.file}`);
  }

  console.log("");
  if (missingCount === 0) {
    console.log("Status: all required files are present.");
    process.exit(0);
  }

  console.log(`Status: ${missingCount} required file(s) missing.`);
  process.exit(1);
}

run();
