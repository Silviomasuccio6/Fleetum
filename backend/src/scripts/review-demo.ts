import { reviewDemo, closeReviewedDemo } from "../application/services/demo-retention-review.js";
import { prisma } from "../infrastructure/database/prisma/client.js";
import { readFileSync } from "node:fs";

// Restricted operator tooling. Supply the case reference via standard input, never a contact.
try {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== "--confirm-reviewed-demo"))
    throw new Error("Argomenti non ammessi");
  const input = JSON.parse(readFileSync(0, "utf8"));
  if (typeof input.id !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(input.id))
    throw new Error("Riferimento non valido");
  const result = args.length === 0
    ? await reviewDemo(input.id)
    : await closeReviewedDemo(input.id, input.revision, input.mailboxConfirmed);
  console.log(JSON.stringify(result));
} catch {
  console.error("Operazione non confermata. Verificare input, stato e conversazione prima di riprovare.");
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
