"use client";

import Papa from "papaparse";
import { readSheet } from "read-excel-file/browser";
import type { RawRow } from "./normalize";

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const ACCEPTED_EXTENSIONS = [".csv", ".xlsx"];

export type ParsedSheet = {
  headers: string[];
  rows: RawRow[]; // keyed by header
};

/** Gives blank or repeated headers a unique, readable name. */
export function uniqueHeaders(raw: unknown[]): string[] {
  const seen = new Map<string, number>();
  return raw.map((h, i) => {
    let name = String(h ?? "").replace(/^﻿/, "").trim();
    if (!name) name = `Column ${i + 1} (no header)`;
    const count = seen.get(name) ?? 0;
    seen.set(name, count + 1);
    return count ? `${name} (${count + 1})` : name;
  });
}

function toRows(headers: string[], data: unknown[][]): RawRow[] {
  return data
    .filter((cells) => cells.some((c) => c !== null && c !== undefined && String(c).trim() !== ""))
    .map((cells) => {
      const row: RawRow = {};
      headers.forEach((h, i) => {
        const cell = cells[i];
        row[h] = cell === null || cell === undefined ? "" : cell instanceof Date ? cell.toISOString() : String(cell);
      });
      return row;
    });
}

export async function parseLeadFile(file: File): Promise<ParsedSheet> {
  const name = file.name.toLowerCase();
  if (file.size > MAX_FILE_BYTES) throw new Error("The file is larger than 5 MB. Split it into smaller files.");
  if (file.size === 0) throw new Error("The file is empty.");

  if (name.endsWith(".csv")) {
    const text = await file.text();
    const result = Papa.parse<string[]>(text, { skipEmptyLines: "greedy" });
    if (result.errors.length && !result.data.length) throw new Error(`Could not read the CSV: ${result.errors[0].message}`);
    const [headerRow, ...data] = result.data;
    if (!headerRow) throw new Error("The file has no header row.");
    const headers = uniqueHeaders(headerRow);
    return { headers, rows: toRows(headers, data) };
  }

  if (name.endsWith(".xlsx")) {
    // First worksheet only.
    const sheet = await readSheet(file);
    const [headerRow, ...data] = sheet as unknown[][];
    if (!headerRow) throw new Error("The first sheet has no header row.");
    const headers = uniqueHeaders(headerRow);
    return { headers, rows: toRows(headers, data) };
  }

  throw new Error("Upload a .csv or .xlsx file.");
}
