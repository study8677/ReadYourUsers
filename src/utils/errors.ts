/** Detect HTTP 401/403 or missing credential errors that should fail fast and block deployment. */
export function isAuthenticationError(error: unknown): boolean {
  if (typeof error === "object" && error !== null && "status" in error) {
    const status = (error as { status?: number }).status;
    if (status === 401 || status === 403) {
      return true;
    }
  }

  const message = error instanceof Error ? error.message : String(error);
  return (
    /\b401\b/.test(message) ||
    /\b403\b/.test(message) ||
    /OPENAI_API_KEY not set/i.test(message) ||
    /ANTHROPIC_API_KEY not set/i.test(message) ||
    /READYOURUSERS_GITHUB_TOKEN.*not set/i.test(message) ||
    /unauthorized|invalid api key|bad credentials|authentication/i.test(message)
  );
}
