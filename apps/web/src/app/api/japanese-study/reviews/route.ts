import { studyCalendarQueuedHeader } from "@/lib/achievements/study-award-public";
import { learningResponse } from "@/lib/learning-runtime";
import { prisma } from "@/lib/prisma";
import { authenticatedPrivateApi, readPrivateApiJson } from "@/lib/private-api";
import { submitJapaneseStudyReview } from "@/lib/study/japanese-service";

async function handlePOST(req: Request) {
  let studyDayQueued = false;
  const response = await authenticatedPrivateApi(req, async actorId =>
    submitJapaneseStudyReview(prisma, actorId, await readPrivateApiJson(req), () => { studyDayQueued = true; }));
  if (studyDayQueued) response.headers.set(studyCalendarQueuedHeader, "1");
  return response;
}

export function POST(req: Request) {
  return learningResponse(req, "study.review", () => handlePOST(req));
}
