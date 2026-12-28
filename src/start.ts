export function startReply(text: string, userId: number): string | null {
  return /^\/start(?:@[a-zA-Z0-9_]+)?(?:\s.*)?$/s.test(text.trim())
    ? `Привет, ${userId}!`
    : null;
}
