export type ChatTurn = { role: "user" | "assistant"; content: string };

export interface ChatOptions {
  system: string;
  messages: ChatTurn[];
  maxTokens?: number;
  /** Ask the model for a JSON object (used for summaries). */
  json?: boolean;
  signal?: AbortSignal;
}

export interface AIProvider {
  readonly name: string;
  readonly chatModel: string;
  /** Stored next to each vector, so a provider/model switch is detectable. */
  readonly embedModel: string;
  embed(texts: string[], kind: "document" | "query"): Promise<Float32Array[]>;
  chatStream(opts: ChatOptions): AsyncIterable<string>;
  chat(opts: ChatOptions): Promise<string>;
}

export class AIError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}
