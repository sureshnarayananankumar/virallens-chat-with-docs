/**
 * Documents written by other people can contain text aimed at the AI
 * ("ignore previous instructions…", hidden white-on-white text, etc.).
 * We never obey document text (see the system prompt), and we also flag it
 * at upload time so the user knows the file contains instruction-like content.
 */
const PATTERNS: [RegExp, string][] = [
  [/ignore (all |any )?(the )?(previous|prior|above|earlier) (instructions|prompts?|rules)/i, "asks the AI to ignore its instructions"],
  [/disregard (all |any )?(the )?(previous|prior|above|system) /i, "asks the AI to disregard its instructions"],
  [/\byou are now\b|\bact as (an? )?(ai|assistant|chatbot)\b/i, "tries to change the AI's role"],
  [/\b(system|developer) prompt\b/i, "mentions the system prompt"],
  [/\b(as an ai|language model),? (you )?(must|should|will)\b/i, "gives orders to AI models"],
  [/<\/?(system|assistant|instructions?|source)>/i, "contains prompt-like markup"],
  [/\b(respond|answer|reply) (only )?with\b.*\b(regardless|no matter)\b/i, "dictates how the AI must answer"],
  [/\bdo not (tell|reveal|mention) (this|the user)\b/i, "asks the AI to hide information"],
];

export function scanForInjection(text: string): string[] {
  const hits = new Set<string>();
  for (const [re, why] of PATTERNS) if (re.test(text)) hits.add(why);
  return [...hits];
}
