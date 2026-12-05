import { CommandOp, PlaybackStatus } from './types';

export const DRIFT_SOFT_THRESHOLD_SEC = 0.15;
export const DRIFT_HARD_THRESHOLD_SEC = 1.0;

export interface RoomClockSnapshot {
  currentTime: number;
  status: PlaybackStatus;
  speed: number;
  updatedAt: number;
}

/**
 * Computes the authoritative playback position at `nowMs` based on the last room snapshot.
 */
export function computeExpectedTime(snapshot: RoomClockSnapshot, nowMs: number): number {
  if (snapshot.status !== 'playing') {
    return Math.max(0, snapshot.currentTime);
  }
  const elapsedSec = Math.max(0, (nowMs - snapshot.updatedAt) / 1000);
  return Math.max(0, snapshot.currentTime + elapsedSec * snapshot.speed);
}

/**
 * Computes the client's target playback position on command arrival, compensating for
 * network transit (RTT/2) and estimated server-client clock skew.
 */
export function computeTargetTimeOnCommand(params: {
  cmdTime: number;
  cmdServerAt: number;
  clientNowMs: number;
  clockOffsetMs: number;
  rttMs: number;
  speed: number;
  op: CommandOp;
}): number {
  const { cmdTime, cmdServerAt, clientNowMs, clockOffsetMs, rttMs, speed, op } = params;
  if (op === 'pause' || op === 'buffer') {
    return Math.max(0, cmdTime);
  }
  // Estimated server time right now: clientNowMs + clockOffsetMs
  const estServerNow = clientNowMs + clockOffsetMs;
  const elapsedSinceServerMs = Math.max(0, estServerNow - cmdServerAt) + Math.max(0, rttMs / 2);
  if (op === 'play') {
    return Math.max(0, cmdTime + (elapsedSinceServerMs / 1000) * speed);
  }
  return Math.max(0, cmdTime);
}

export interface DriftEvaluation {
  action: 'none' | 'nudge' | 'seek';
  driftSec: number;
  recommendedRate: number;
}

/**
 * Evaluates local vs expected playback drift.
 * - <= 150ms: no adjustment
 * - 150ms..1000ms: gentle playbackRate nudge (0.95x or 1.05x)
 * - > 1000ms: hard seek
 */
export function evaluateDrift(
  localTime: number,
  expectedTime: number,
  baseSpeed = 1
): DriftEvaluation {
  const driftSec = expectedTime - localTime;
  const absDrift = Math.abs(driftSec);

  if (absDrift <= DRIFT_SOFT_THRESHOLD_SEC) {
    return { action: 'none', driftSec, recommendedRate: baseSpeed };
  }

  if (absDrift <= DRIFT_HARD_THRESHOLD_SEC) {
    // Positive driftSec means client is behind -> speed up slightly
    const factor = driftSec > 0 ? 1.05 : 0.95;
    return {
      action: 'nudge',
      driftSec,
      recommendedRate: Number((baseSpeed * factor).toFixed(3)),
    };
  }

  return { action: 'seek', driftSec, recommendedRate: baseSpeed };
}

/**
 * Returns true if an incoming command is older than the last applied command and should be coalesced/ignored.
 */
export function shouldCoalesceCommand(params: {
  incomingAt: number;
  incomingSeq?: number;
  lastAt: number;
  lastSeq?: number;
}): boolean {
  const { incomingAt, incomingSeq, lastAt, lastSeq } = params;
  if (incomingSeq !== undefined && lastSeq !== undefined) {
    return incomingSeq <= lastSeq;
  }
  return incomingAt < lastAt;
}

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}
