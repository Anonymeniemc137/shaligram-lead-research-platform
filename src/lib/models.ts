/**
 * Claude models an admin can choose for research and writing. Check
 * https://docs.claude.com for the current list before adding entries.
 */
export const CLAUDE_MODELS = [
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 — balanced (recommended)" },
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 — most capable, higher cost" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 — fastest, lowest cost" },
] as const;
