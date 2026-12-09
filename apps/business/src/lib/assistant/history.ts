import {
  MAX_ANSWER_CHARS,
  MAX_QUESTION_CHARS,
  MAX_TOTAL_CHARS,
  MAX_TURNS,
  type ChatTurn,
} from "./limits";

/** One earlier question and the answer the browser kept for it. */
export interface AnsweredPair {
  question: string;
  answer: string;
}

const MAX_PAIRS = Math.floor((MAX_TURNS - 1) / 2);

/**
 * What the panel sends with a new question: the newest earlier pairs that
 * fit the route's limits (parseConversation), oldest first, then the question.
 * Older pairs are dropped rather than the request refused, so a long chat
 * keeps working.
 */
export function conversationToSend(pairs: AnsweredPair[], question: string): ChatTurn[] {
  const asked = question.trim().slice(0, MAX_QUESTION_CHARS);
  let total = asked.length;
  const kept: ChatTurn[] = [];
  let count = 0;
  for (let i = pairs.length - 1; i >= 0 && count < MAX_PAIRS; i--) {
    const q = pairs[i]!.question.trim().slice(0, MAX_QUESTION_CHARS).trim();
    const a = pairs[i]!.answer.trim().slice(0, MAX_ANSWER_CHARS).trim();
    if (!q || !a) continue;
    if (total + q.length + a.length > MAX_TOTAL_CHARS) break;
    total += q.length + a.length;
    kept.unshift({ role: "user", text: q }, { role: "assistant", text: a });
    count += 1;
  }
  return [...kept, { role: "user", text: asked }];
}
