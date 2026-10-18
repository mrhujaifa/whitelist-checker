import { getAddress, isAddress, type Address } from "viem";

export interface ParsedAddresses {
  valid: Address[];
  invalid: string[];
  duplicates: number;
}

const SEPARATORS = /[\s,;]+/;
const WRAPPING_QUOTES = /^["']+|["']+$/g;

/**
 * Parses free-form text (newline / comma / space separated, CSV-ish) into
 * unique, checksummed addresses. All-lowercase input is accepted; mixed-case
 * input must carry a valid EIP-55 checksum.
 */
export function parseAddresses(input: string): ParsedAddresses {
  const seen = new Set<string>();
  const valid: Address[] = [];
  const invalid: string[] = [];
  let duplicates = 0;

  for (const raw of input.split(SEPARATORS)) {
    const token = raw.replace(WRAPPING_QUOTES, "");
    if (!token) continue;

    if (!isAddress(token, { strict: true })) {
      invalid.push(token);
      continue;
    }

    const key = token.toLowerCase();
    if (seen.has(key)) {
      duplicates += 1;
      continue;
    }
    seen.add(key);
    valid.push(getAddress(token));
  }

  return { valid, invalid, duplicates };
}
