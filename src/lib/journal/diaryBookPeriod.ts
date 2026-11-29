/**
 * Server-side DiaryBook period loaders (Prisma).
 * Client UI and client-reachable helpers must import from diaryBookPeriodShared.ts.
 */

import { prisma } from "@/lib/db";
import {
  journalEntryCreatedAtRangeForBookPeriod,
  parseDiaryBookDateRange,
} from "@/lib/journal/diaryBookPeriodShared";

export {
  NO_ENTRIES_IN_DIARY_BOOK_PERIOD_MESSAGE,
  NO_INCLUDED_ENTRIES_IN_DIARY_BOOK_PERIOD_MESSAGE,
  parseDiaryBookDateInput,
  parseDiaryBookDateRange,
  journalEntryCreatedAtRangeForBookPeriod,
  type DiaryBookDateRange,
} from "@/lib/journal/diaryBookPeriodShared";

export async function countJournalEntriesInDiaryBookPeriod(params: {
  email: string;
  profileId: string;
  startDate: string;
  endDate: string;
}): Promise<number> {
  const range = parseDiaryBookDateRange(params.startDate, params.endDate);
  if (!range) return 0;
  const createdAt = journalEntryCreatedAtRangeForBookPeriod(range);
  return prisma.journalEntry.count({
    where: {
      email: params.email,
      profileId: params.profileId,
      createdAt,
      includeInBook: true,
    },
  });
}
