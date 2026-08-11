import fs from "fs";
import os from "os";
import path from "path";

/**
 * Caps Gemini calls below the documented free-tier ceilings so the app can
 * never generate billable overflow traffic. Counters live in a temp file so
 * they survive dev-server restarts and serverless warm/cold cycles on the same
 * instance. On multi-instance deploys each instance keeps its own counters —
 * the account-level protection is leaving Cloud Billing unlinked.
 */

export type QuotaDecision =
  | { allowed: true; remainingToday: number }
  | { allowed: false; reason: "minute" | "day"; retryAfterSeconds: number };

type UsageState = {
  day: string;
  dayCount: number;
  minuteStart: number;
  minuteCount: number;
};

const STATE_FILE = path.join(os.tmpdir(), "newstostock-gemini-usage.json");

function limits() {
  const rpm = Number(process.env.GEMINI_MAX_RPM ?? 8);
  const rpd = Number(process.env.GEMINI_MAX_RPD ?? 150);
  return {
    rpm: Number.isFinite(rpm) && rpm > 0 ? Math.floor(rpm) : 8,
    rpd: Number.isFinite(rpd) && rpd > 0 ? Math.floor(rpd) : 150,
  };
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function readState(): UsageState {
  const fresh: UsageState = {
    day: today(),
    dayCount: 0,
    minuteStart: Date.now(),
    minuteCount: 0,
  };
  try {
    const raw = fs.readFileSync(STATE_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<UsageState>;
    if (typeof parsed.day !== "string") return fresh;
    return {
      day: parsed.day,
      dayCount: Number(parsed.dayCount) || 0,
      minuteStart: Number(parsed.minuteStart) || Date.now(),
      minuteCount: Number(parsed.minuteCount) || 0,
    };
  } catch {
    return fresh;
  }
}

function writeState(state: UsageState): void {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(state), "utf8");
  } catch {
    // A read-only tmp dir must not break analysis; in-request limits still apply.
  }
}

/** Reserves one Gemini call, or refuses when a cap would be crossed. */
export function reserveGeminiCall(): QuotaDecision {
  const { rpm, rpd } = limits();
  const now = Date.now();
  const state = readState();

  if (state.day !== today()) {
    state.day = today();
    state.dayCount = 0;
  }
  if (now - state.minuteStart >= 60_000) {
    state.minuteStart = now;
    state.minuteCount = 0;
  }

  if (state.dayCount >= rpd) {
    writeState(state);
    const midnight = new Date();
    midnight.setUTCHours(24, 0, 0, 0);
    return {
      allowed: false,
      reason: "day",
      retryAfterSeconds: Math.max(1, Math.ceil((midnight.getTime() - now) / 1000)),
    };
  }

  if (state.minuteCount >= rpm) {
    writeState(state);
    return {
      allowed: false,
      reason: "minute",
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((state.minuteStart + 60_000 - now) / 1000)
      ),
    };
  }

  state.dayCount += 1;
  state.minuteCount += 1;
  writeState(state);
  return { allowed: true, remainingToday: rpd - state.dayCount };
}

export function usageSnapshot(): {
  day: string;
  callsToday: number;
  maxPerDay: number;
  maxPerMinute: number;
} {
  const { rpm, rpd } = limits();
  const state = readState();
  return {
    day: state.day,
    callsToday: state.day === today() ? state.dayCount : 0,
    maxPerDay: rpd,
    maxPerMinute: rpm,
  };
}
