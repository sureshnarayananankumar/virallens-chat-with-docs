import { randomUUID, createHash } from "node:crypto";

export const id = () => randomUUID();
export const now = () => Date.now();
export const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Normalise a filename into a key used to spot "a newer version of the same file". */
export function familyKey(filename: string) {
  let key = filename.toLowerCase().replace(/\.[a-z0-9]{1,5}$/, "");
  const suffix = /[\s_\-.]*(\(\d+\)|copy|final|latest|updated|revised|draft|rev\s?\d+|v\s?\d+(\.\d+)*|\d{4}[-_.]?\d{2}([-_.]?\d{2})?)$/;
  for (let i = 0; i < 5; i++) {
    const next = key.replace(suffix, "");
    if (next === key || next.trim() === "") break;
    key = next;
  }
  return key.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function titleFromFilename(filename: string) {
  const base = filename.replace(/\.[a-z0-9]+$/i, "").replace(/[_]+/g, " ").trim();
  return base.length ? base : filename;
}
