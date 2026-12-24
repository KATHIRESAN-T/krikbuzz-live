import { useEffect, useRef, useState } from 'react';

/**
 * Auto-reconnecting WebSocket hook implementing client-side `since=<seq>` replay
 * with strict deduplication, exponential backoff + jitter, and replay indicator.
 */
export function useMatchSocket({
  matchId,
  initialLastSeq = 0,
  onBall,
  onCommentary,
  onChat,
  onLeaderboard,
  onPredictionScored,
  onSummary,
  onSnapshot,
  onReset,
  onSimStatus,
}) {
  const [status, setStatus] = useState('connecting'); // 'connecting' | 'live' | 'reconnecting' | 'offline'
  const [replayedCount, setReplayedCount] = useState(0);
  const [lastSeq, setLastSeq] = useState(initialLastSeq);
  const [instanceId, setInstanceId] = useState('');

  const lastSeqRef = useRef(initialLastSeq);
  const hasConnectedOnceRef = useRef(false);
  const callbacksRef = useRef({});
  callbacksRef.current = {
    onBall,
    onCommentary,
    onChat,
    onLeaderboard,
    onPredictionScored,
    onSummary,
    onSnapshot,
    onReset,
    onSimStatus,
  };

  useEffect(() => {
    lastSeqRef.current = 0;
    hasConnectedOnceRef.current = false;
    setLastSeq(0);
    setReplayedCount(0);
  }, [matchId]);

  useEffect(() => {
    if (initialLastSeq > lastSeqRef.current) {
      lastSeqRef.current = initialLastSeq;
      setLastSeq(initialLastSeq);
    }
  }, [initialLastSeq]);

  useEffect(() => {
    if (!matchId) return undefined;

    let ws = null;
    let closedByUser = false;
    let retryTimer = null;
    let pingTimer = null;
    let attempt = 0;
    let replayBadgeTimer = null;

    const connect = () => {
      if (closedByUser) return;
      if (!navigator.onLine) {
        setStatus('offline');
        return;
      }

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const base = `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}`;
      // On reconnect (or when we already have a cached seq), ask for every missed ball since lastSeq!
      const useSince = hasConnectedOnceRef.current || lastSeqRef.current > 0;
      const url = useSince ? `${base}&since=${lastSeqRef.current}` : base;
      const startSeq = lastSeqRef.current;
      let caughtUpThisConnect = 0;

      setStatus(hasConnectedOnceRef.current ? 'reconnecting' : 'connecting');

      try {
        ws = new WebSocket(url);
      } catch {
        scheduleReconnect();
        return;
      }

      ws.onopen = () => {
        attempt = 0;
        hasConnectedOnceRef.current = true;
        setStatus('live');
        pingTimer = setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25_000);
      };

      ws.onmessage = (evt) => {
        let msg;
        try {
          msg = JSON.parse(evt.data);
        } catch {
          return;
        }
        const cb = callbacksRef.current;
        switch (msg.type) {
          case 'snapshot': {
            if (msg.instanceId) setInstanceId(msg.instanceId);
            if (Number(msg.lastSeq) > lastSeqRef.current) {
              lastSeqRef.current = Number(msg.lastSeq);
              setLastSeq(lastSeqRef.current);
            }
            cb.onSnapshot?.(msg);
            break;
          }
          case 'ball': {
            if (msg.seq <= lastSeqRef.current) return; // strict client-side deduplication
            const wasGap = useSince && msg.seq > startSeq && msg.seq <= lastSeqRef.current + 1;
            lastSeqRef.current = msg.seq;
            setLastSeq(msg.seq);
            if (wasGap && useSince && caughtUpThisConnect < 50 && msg.timestamp) {
              const ageMs = Date.now() - Date.parse(msg.timestamp);
              if (ageMs > 3500) {
                caughtUpThisConnect += 1;
                setReplayedCount(caughtUpThisConnect);
                clearTimeout(replayBadgeTimer);
                replayBadgeTimer = setTimeout(() => setReplayedCount(0), 5000);
              }
            }
            cb.onBall?.(msg, { replayed: useSince && Date.now() - Date.parse(msg.timestamp || '') > 3500 });
            break;
          }
          case 'commentary':
            cb.onCommentary?.(msg);
            break;
          case 'chat':
            cb.onChat?.(msg);
            break;
          case 'leaderboard':
            cb.onLeaderboard?.(msg.leaderboard || []);
            break;
          case 'prediction_scored':
            cb.onPredictionScored?.(msg);
            break;
          case 'innings_summary':
            cb.onSummary?.(msg.summary);
            break;
          case 'match_reset':
            cb.onReset?.(msg);
            break;
          case 'sim_status':
            cb.onSimStatus?.(msg);
            break;
          default:
            break;
        }
      };

      ws.onclose = () => {
        clearInterval(pingTimer);
        if (!closedByUser) {
          setStatus(navigator.onLine ? 'reconnecting' : 'offline');
          scheduleReconnect();
        }
      };

      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          // ignore
        }
      };
    };

    const scheduleReconnect = () => {
      if (closedByUser) return;
      attempt += 1;
      const baseDelay = Math.min(8000, 600 * Math.pow(1.6, attempt - 1));
      const jitter = Math.floor(Math.random() * 350);
      clearTimeout(retryTimer);
      retryTimer = setTimeout(connect, baseDelay + jitter);
    };

    const handleOnline = () => {
      clearTimeout(retryTimer);
      connect();
    };
    const handleOffline = () => {
      setStatus('offline');
      if (ws) ws.close();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      closedByUser = true;
      clearTimeout(retryTimer);
      clearTimeout(replayBadgeTimer);
      clearInterval(pingTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (ws) ws.close();
    };
  }, [matchId]);

  return { status, lastSeq, replayedCount, instanceId };
}
