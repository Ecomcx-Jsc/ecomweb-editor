/** Chữ chờ của hộp AI: chưa có chữ đầu thì báo "đang suy nghĩ" kèm số giây trôi qua; có chữ rồi thì "đang viết". */
export function aiWaitText(l: { aiWorking: string; aiThinking: string }, seconds: number, hasText: boolean): string {
  return hasText ? l.aiWorking : l.aiThinking.replace("{n}", String(Math.max(0, Math.floor(seconds))));
}
