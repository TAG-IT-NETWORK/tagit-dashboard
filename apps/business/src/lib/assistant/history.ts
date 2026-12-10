import {
  MAX_ANSWER_CHARS,
  MAX_CONVERSATION_BYTES,
  MAX_QUESTION_CHARS,
  MAX_TOTAL_CHARS,
  MAX_TURNS,
  type ChatFile,
  type ChatTurn,
} from "./limits";

/** One earlier question and the answer the browser kept for it. */
export interface AnsweredPair {
  question: string;
  answer: string;
  /** The file attached to that question, if any. */
  file?: ChatFile;
}

const MAX_PAIRS = Math.floor((MAX_TURNS - 1) / 2);
/**
 * Room for the conversation under the route's byte cap. An attached file has
 * its own room on top (MAX_BODY_BYTES), so it is not counted here.
 */
const BODY_BUDGET = MAX_CONVERSATION_BYTES - 1_000;

const encoder = new TextEncoder();
/** Bytes a turn adds to the request body, as JSON with a separating comma. */
function turnBytes(turn: ChatTurn): number {
  return encoder.encode(JSON.stringify(turn)).length + 1;
}

/**
 * What the panel sends with a new question: the newest earlier pairs that
 * fit the route's limits (parseConversation), oldest first, then the question.
 * Older pairs are dropped rather than the request refused, so a long chat
 * keeps working. Both limits count: characters (parseConversation) and the
 * body's size in bytes (MAX_CONVERSATION_BYTES), since text in many languages
 * takes two to four bytes a character. Only one file is sent: the newest.
 */
export function conversationToSend(
  pairs: AnsweredPair[],
  question: string,
  file?: ChatFile,
): ChatTurn[] {
  const asked = question.trim().slice(0, MAX_QUESTION_CHARS);
  let total = asked.length;
  let bytes = encoder.encode('{"messages":[]}').length + turnBytes({ role: "user", text: asked });
  const kept: ChatTurn[] = [];
  // The newest file wins: one attached now, or else the newest earlier one
  // whose question is still sent. Every other file is left out.
  let fileToSend = file;
  let count = 0;
  for (let i = pairs.length - 1; i >= 0 && count < MAX_PAIRS; i--) {
    const q = pairs[i]!.question.trim().slice(0, MAX_QUESTION_CHARS).trim();
    const a = pairs[i]!.answer.trim().slice(0, MAX_ANSWER_CHARS).trim();
    if (!q || !a) continue;
    const pair: ChatTurn[] = [
      { role: "user", text: q },
      { role: "assistant", text: a },
    ];
    const pairBytes = turnBytes(pair[0]!) + turnBytes(pair[1]!);
    if (total + q.length + a.length > MAX_TOTAL_CHARS || bytes + pairBytes > BODY_BUDGET) break;
    total += q.length + a.length;
    bytes += pairBytes;
    const earlierFile = pairs[i]!.file;
    if (fileToSend === undefined && earlierFile !== undefined) {
      fileToSend = earlierFile;
      pair[0] = { ...pair[0]!, file: earlierFile };
    }
    kept.unshift(...pair);
    count += 1;
  }
  const last: ChatTurn = file ? { role: "user", text: asked, file } : { role: "user", text: asked };
  return [...kept, last];
}
