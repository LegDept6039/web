import "server-only";
import { connection } from "next/server";
import { readContentConfig } from "@/lib/content/config";
import { readMockCollection } from "@/lib/content/mock";
import { mockSessionPage, readSessionPage } from "./session-directory";

export async function getSessionPage(term: string, requested: unknown) {
  const config = readContentConfig(process.env);
  if (config.source === "mock")
    return mockSessionPage(readMockCollection("sessions"), term, requested);
  await connection();
  return readSessionPage(term, requested, config.supabase);
}
