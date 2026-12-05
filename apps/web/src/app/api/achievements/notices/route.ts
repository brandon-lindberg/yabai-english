import { auth } from "@/auth";
import { drainAchievementWork, readUndeliveredAwardNotices } from "@/lib/achievements/achievement-work";
import { achievementScope } from "@/lib/achievements/rarity";
import { achievementNoticeLimit } from "@/lib/achievements/study-award-public";
import { isTeacherCabinetRole } from "@/lib/dashboard/teacher-cabinet-role";
import { prisma } from "@/lib/prisma";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return new Response(null, { status: 401, headers });
  const { id: userId, role, learningLanguage } = session.user;
  const scope = achievementScope(isTeacherCabinetRole(role), learningLanguage ?? "ENGLISH");
  const params = new URL(request.url).searchParams;
  const known = params.getAll("seen");
  if (known.length > achievementNoticeLimit || known.some(id => !/^[a-z0-9-]{1,64}$/.test(id))) {
    return new Response(null, { status: 400, headers });
  }

  // Only a committed, due study job can bypass the normal shared drain cadence.
  const due = params.has("studyDay") && scope !== "TEACHING" && await prisma.achievementWork.findUnique({
    where: { userId_scope_source: { userId, scope, source: "study" } }, select: { dueAt: true, leaseUntil: true },
  });
  const now = new Date();
  await drainAchievementWork(prisma, now, Boolean(due && due.dueAt <= now && (!due.leaseUntil || due.leaseUntil <= now)));
  const awards = await readUndeliveredAwardNotices(prisma, userId, scope, known);
  return Response.json({ userId, awards }, { headers });
}
