import { readFileSync } from "node:fs";
import { reviewPendingSignup } from "../application/services/signup-retention-review.js";
import { prisma } from "../infrastructure/database/prisma/client.js";

// A single internal reference on stdin. No write mode, no list or web route.
try {
  if (process.argv.length !== 2) throw new Error();
  const id = readFileSync(0, "utf8").trim();
  console.log(JSON.stringify({ state: await reviewPendingSignup(id) }));
} catch {
  console.error("Riesame non completato. Verificare la pratica separatamente.");
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
