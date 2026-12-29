import { createHash } from "crypto";

// A short fingerprint of a stored password hash. A demo session remembers it
// at sign-in; when the demo password changes, the fingerprint no longer
// matches and the session ends. Node-only (kept out of the edge-safe demo.ts).
export function passwordStamp(hash: string | null | undefined): string | null {
  if (!hash) return null;
  return createHash("sha256").update(hash).digest("hex").slice(0, 16);
}
