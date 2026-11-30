"use client";

import Image from "next/image";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import { InterfaceIcon } from "@/components/ui/interface-icon";
import { achievementNoticeSchema, noticeFromStudyAward, type AchievementNotice, type StudyAward } from "@/lib/achievements/study-award-public";
import { subscribeRealtime } from "@/lib/realtime-client";
import { appPathForLocale } from "@/lib/i18n-app-path";

const maxReceipts = 64;
const maxPending = 64;
const pendingAwardsSchema = achievementNoticeSchema.array().max(maxPending);
const awardKey = ({ scope, id, awardedAt }: AchievementNotice) => `${scope}:${id}:${awardedAt}`;

function readStorage(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "[]");
  } catch { return []; }
}

function writeStorage(key: string, items: readonly unknown[]) {
  try { localStorage.setItem(key, JSON.stringify(items)); } catch { /* Keep using the in-memory queue. */ }
}

type AnnounceStudyAwards = (awards?: readonly StudyAward[]) => void;
const StudyAwardAnnouncement = createContext<AnnounceStudyAwards>(() => {});
export const useStudyAwardAnnouncement = () => useContext(StudyAwardAnnouncement);

export function StudyAchievementPopups({ children, userId, scope }: {
  children: ReactNode; userId: string; scope: AchievementNotice["scope"];
}) {
  const queue = useRef<AchievementNotice[]>([]);
  const seen = useRef<string[]>([]);
  const [current, setCurrent] = useState<AchievementNotice>();
  const receiptKey = `studio-seen-study-awards:${userId}`;
  const queueKey = `studio-pending-study-awards:${userId}:${scope}`;
  const reconcile = useCallback((batch: readonly AchievementNotice[] = [], dismissed?: string) => {
    const savedReceipts = readStorage(receiptKey);
    const completed = new Set(seen.current);
    if (Array.isArray(savedReceipts)) {
      for (const key of savedReceipts.slice(-maxReceipts)) if (typeof key === "string") completed.add(key);
    }
    if (dismissed) completed.add(dismissed);
    seen.current = [...completed].slice(-maxReceipts);
    if (dismissed) writeStorage(receiptKey, seen.current);

    // Keep waiting awards across a PWA reload and record receipts after each popup finishes.
    const savedQueue = pendingAwardsSchema.safeParse(readStorage(queueKey));
    const next: AchievementNotice[] = [];
    for (const award of [...queue.current, ...(savedQueue.data ?? []), ...batch]) {
      const key = awardKey(award);
      if (award.scope !== scope || completed.has(key)) continue;
      completed.add(key);
      next.push(award);
      if (next.length === maxPending) break;
    }
    if (next.length === queue.current.length && next.every((award, index) => award === queue.current[index])) return;
    queue.current = next;
    writeStorage(queueKey, next);
    setCurrent(next[0]);
  }, [queueKey, receiptKey, scope]);
  const announce = useCallback<AnnounceStudyAwards>(batch => {
    if (batch?.length) reconcile(batch.map(noticeFromStudyAward));
  }, [reconcile]);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) reconcile(); });
    function resume() { if (!document.hidden) reconcile(); }
    document.addEventListener("visibilitychange", resume);
    const unsubscribe = subscribeRealtime({
      onAchievements: reconcile,
      onChatUpdate: () => {}, onNotificationsUpdate: () => {}, onConnected: () => {},
    });
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", resume);
      unsubscribe();
    };
  }, [reconcile]);
  const dismiss = useCallback((key: string) => {
    if (queue.current[0] && awardKey(queue.current[0]) === key) reconcile([], key);
  }, [reconcile]);
  const t = useTranslations("study");
  const locale = useLocale();
  const title = current?.title[locale === "ja" ? 1 : 0];
  const label = current ? t("achievementUnlocked") : "";

  return <>
    <StudyAwardAnnouncement value={announce}>{children}</StudyAwardAnnouncement>
    <span role="status" aria-live="polite" className="sr-only">{title ? `${label} ${title}` : ""}</span>
    {current && title && createPortal(
      <AchievementPopup key={awardKey(current)} award={current}
        title={title} label={label} dismiss={dismiss} closeLabel={t("dismissAchievement")} />,
      document.body,
    )}
  </>;
}

function AchievementPopup({ award, title, label, dismiss, closeLabel }: {
  award: AchievementNotice; title: string; label: string; dismiss: (key: string) => void; closeLabel: string;
}) {
  const locale = useLocale();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const remaining = useRef(5_000);
  const key = awardKey(award);
  const query = new URLSearchParams({ view: "collected", piece: award.id });

  useEffect(() => {
    if (hovered || focused) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let started = 0;
    function pause() {
      if (timer === undefined) return;
      clearTimeout(timer);
      timer = undefined;
      remaining.current = Math.max(0, remaining.current - (performance.now() - started));
    }
    function sync() {
      if (document.hidden) pause();
      else if (timer === undefined) {
        started = performance.now();
        timer = setTimeout(() => dismiss(key), remaining.current);
      }
    }
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => {
      pause();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [dismiss, focused, hovered, key]);

  return <div
    data-study-achievement-popup=""
    className="fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[60] mx-auto flex max-w-xs items-center rounded-xl border border-[var(--app-header-border)] bg-surface text-foreground sm:inset-x-auto sm:end-[max(1.25rem,env(safe-area-inset-right))] sm:top-auto sm:bottom-[calc(max(1.25rem,env(safe-area-inset-bottom))+3.5rem)]"
    onPointerEnter={event => { if (event.pointerType === "mouse") setHovered(true); }}
    onPointerLeave={() => setHovered(false)}
    onFocus={() => setFocused(true)}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}
  >
    <a href={appPathForLocale(locale, "/dashboard/art-gallery", query)} target="_blank" rel="noopener"
      className="flex min-w-0 flex-1 items-center gap-3 rounded-s-xl py-2 ps-2 pe-1 hover:bg-[var(--app-hover)]">
      <Image src={award.hidden ? `/api/achievement-art/${award.id}` : `/achievements/${award.id}.png`} alt="" width={48} height={48} unoptimized
        className="size-12 shrink-0 rounded-md [image-rendering:pixelated]" />
      <span className="min-w-0 break-words">
        <span className="block text-xs font-medium text-muted">{label}</span>
        <span className="block text-sm font-bold leading-snug">{title}</span>
      </span>
    </a>
    <button type="button" aria-label={closeLabel} onClick={() => dismiss(key)}
      className="me-1 grid size-11 shrink-0 cursor-pointer place-items-center rounded-md text-muted hover:bg-[var(--app-hover)] hover:text-foreground">
      <InterfaceIcon name="close" />
    </button>
  </div>;
}
