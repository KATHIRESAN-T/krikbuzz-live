import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Shield, WifiOff } from 'lucide-react';
import { api, cacheSnapshot, getStoredToken, getStoredUser, loadCachedSnapshot, saveAuth } from './api.js';
import { getThemeVars } from './teamThemes.js';
import { playMatchSound } from './utils/sfx.js';
import { useMatchSocket } from './hooks/useMatchSocket.js';
import { Header } from './components/Header.jsx';
import { BroadcastTicker } from './components/BroadcastTicker.jsx';
import { Scoreboard } from './components/Scoreboard.jsx';
import { CommentaryTab } from './components/CommentaryTab.jsx';
import { PredictTab } from './components/PredictTab.jsx';
import { ChatTab } from './components/ChatTab.jsx';
import { AskTab } from './components/AskTab.jsx';
import { ScorecardTab } from './components/ScorecardTab.jsx';
import { AdminTab } from './components/AdminTab.jsx';
import { AuthModal } from './components/AuthModal.jsx';
import { MobileNav, TAB_ITEMS } from './components/MobileNav.jsx';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

export default function App() {
  const [matches, setMatches] = useState([]);
  const [activeMatchId, setActiveMatchId] = useState('demo');
  const [activeTab, setActiveTab] = useState('commentary');
  const [scoreboard, setScoreboard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [chat, setChat] = useState([]);
  const [summaries, setSummaries] = useState([]);
  const [myPredictions, setMyPredictions] = useState([]);
  const [isPaused, setIsPaused] = useState(false);
  const [initialLastSeq, setInitialLastSeq] = useState(0);

  const [loadingMatch, setLoadingMatch] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [usingOfflineCache, setUsingOfflineCache] = useState(false);
  const [cachedAt, setCachedAt] = useState('');

  const [user, setUser] = useState(() => getStoredUser());
  const [authOpen, setAuthOpen] = useState(false);
  const [eventFx, setEventFx] = useState(null); // { id, kind: 'four' | 'six' | 'wicket' }
  const [sfxEnabled, setSfxEnabled] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [pushEnabled, setPushEnabled] = useState(false);
  const pushSupported = typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator;

  const toastIdRef = useRef(0);
  const fxTimerRef = useRef(null);
  const lastCycleRef = useRef(0);
  const sfxEnabledRef = useRef(false);
  sfxEnabledRef.current = sfxEnabled;

  const triggerEventFx = useCallback((kind) => {
    clearTimeout(fxTimerRef.current);
    setEventFx({ id: Date.now(), kind });
    fxTimerRef.current = setTimeout(() => setEventFx(null), 2200);
    if (sfxEnabledRef.current) {
      playMatchSound(kind);
    }
  }, []);
  const pushToast = useCallback((text, type = 'info') => {
    const id = ++toastIdRef.current;
    setToasts((prev) => [...prev.slice(-3), { id, text, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  // Refresh matches strip list
  const refreshMatches = useCallback(async () => {
    try {
      const data = await api.getMatches();
      setMatches(data.matches || []);
    } catch {
      // ignore if offline
    }
  }, []);

  // Load initial snapshot for selected match (with offline localStorage fallback!)
  const loadMatch = useCallback(
    async (matchId) => {
      lastCycleRef.current = 0;
      setLoadingMatch(true);
      setLoadError('');
      try {
        const snap = await api.getMatch(matchId);
        lastCycleRef.current = Number(snap.scoreboard?.cycle || 0);
        setScoreboard(snap.scoreboard);
        setBalls(snap.recentBalls || []);
        setLeaderboard(snap.leaderboard || []);
        setChat(snap.chat || []);
        setSummaries(snap.summaries || []);
        setIsPaused(Boolean(snap.isPaused));
        setInitialLastSeq(Number(snap.lastSeq || 0));
        setUsingOfflineCache(false);
        cacheSnapshot(matchId, snap);
      } catch (err) {
        const cached = loadCachedSnapshot(matchId);
        if (cached?.snapshot) {
          const s = cached.snapshot;
          setScoreboard(s.scoreboard);
          setBalls(s.recentBalls || []);
          setLeaderboard(s.leaderboard || []);
          setChat(s.chat || []);
          setSummaries(s.summaries || []);
          setInitialLastSeq(Number(s.lastSeq || 0));
          setUsingOfflineCache(true);
          setCachedAt(cached.savedAt);
        } else {
          setLoadError(err.message || 'Unable to load match data.');
        }
      } finally {
        setLoadingMatch(false);
      }
    },
    [],
  );

  // Verify stored token on boot
  useEffect(() => {
    const token = getStoredToken();
    if (!token) return;
    api
      .me(token)
      .then((res) => {
        if (res.user) {
          setUser(res.user);
          saveAuth(token, res.user);
        }
      })
      .catch(() => {
        saveAuth('', null);
        setUser(null);
      });
  }, []);

  useEffect(() => {
    refreshMatches();
    loadMatch(activeMatchId);
  }, [activeMatchId, loadMatch, refreshMatches]);

  // Load logged-in fan's predictions
  const loadMyPredictions = useCallback(async () => {
    if (!user) {
      setMyPredictions([]);
      return;
    }
    try {
      const res = await api.getMyPredictions(activeMatchId);
      setMyPredictions(res.predictions || []);
    } catch {
      // ignore
    }
  }, [activeMatchId, user]);

  useEffect(() => {
    loadMyPredictions();
  }, [loadMyPredictions]);

  // Keep offline cache updated whenever scoreboard changes
  useEffect(() => {
    if (!scoreboard || usingOfflineCache) return;
    cacheSnapshot(activeMatchId, {
      scoreboard,
      recentBalls: balls.slice(-40),
      leaderboard,
      chat: chat.slice(-40),
      summaries,
      lastSeq: initialLastSeq,
    });
  }, [activeMatchId, scoreboard, balls, leaderboard, chat, summaries, initialLastSeq, usingOfflineCache]);

  // Realtime WebSocket handlers
  const handleSnapshot = useCallback((msg) => {
    if (msg.scoreboard) {
      lastCycleRef.current = Number(msg.scoreboard.cycle || 0);
      setScoreboard(msg.scoreboard);
    }
    if (Array.isArray(msg.recentBalls)) setBalls(msg.recentBalls);
    if (Array.isArray(msg.leaderboard)) setLeaderboard(msg.leaderboard);
    if (Array.isArray(msg.chat)) setChat(msg.chat);
    if (Array.isArray(msg.summaries)) setSummaries(msg.summaries);
    if (typeof msg.isPaused === 'boolean') setIsPaused(msg.isPaused);
    setUsingOfflineCache(false);
    setLoadError('');
  }, []);

  const handleBall = useCallback(
    (ball, meta = {}) => {
      setUsingOfflineCache(false);
      const isNewCycle = lastCycleRef.current > 0 && ball.cycle > lastCycleRef.current;
      if (ball.cycle > lastCycleRef.current) {
        lastCycleRef.current = ball.cycle;
      }
      setBalls((prev) => {
        if (prev.some((b) => b.seq === ball.seq)) return prev;
        const base = isNewCycle ? [] : prev;
        return [...base, { ...ball, replayed: Boolean(meta.replayed) }].slice(-60);
      });
      if (isNewCycle) {
        setSummaries([]);
      }

      if (ball.scoreboard) {
        setScoreboard((prev) => {
          const prevInn = prev?.innings;
          const nextInn = ball.scoreboard.innings;
          if (prevInn === 1 && nextInn === 2) {
            api.getMatch(activeMatchId).then((snap) => setScoreboard(snap.scoreboard)).catch(() => {});
          }
          return {
            ...(prev || {}),
            ...ball.scoreboard,
            matchId: activeMatchId,
            lastSeq: ball.seq,
          };
        });
      }

      // Sync quick match strip score
      setMatches((prev) =>
        prev.map((m) =>
          m.id === activeMatchId && ball.scoreboard
            ? {
                ...m,
                lastSeq: ball.seq,
                scoreboard: { ...m.scoreboard, ...ball.scoreboard },
              }
            : m,
        ),
      );

      // Kinetic broadcast FX + optional sound + notification on live W / 6 / 4
      if (!meta.replayed) {
        if (ball.isWicket) {
          triggerEventFx('wicket');
          pushToast(
            `WICKET! ${ball.dismissedBatter || ball.batter} out (${ball.wicketType || 'caught'}) b ${ball.bowler}`,
            'wicket',
          );
          if (pushEnabled && pushSupported && Notification.permission === 'granted' && document.hidden) {
            try {
              new Notification('WICKET on Krikbuzz Live!', {
                body: `${ball.dismissedBatter || ball.batter} out b ${ball.bowler}`,
                icon: '/icon.svg',
              });
            } catch {
              // ignore
            }
          }
        } else if (ball.batterRuns === 6) {
          triggerEventFx('six');
          pushToast(`SIX! ${ball.batter} clears the ropes off ${ball.bowler}!`, 'six');
        } else if (ball.batterRuns === 4) {
          triggerEventFx('four');
          pushToast(`FOUR! ${ball.batter} finds the boundary.`, 'four');
        }
      }
    },
    [activeMatchId, pushEnabled, pushSupported, pushToast, triggerEventFx],
  );

  const handleCommentary = useCallback((msg) => {
    setBalls((prev) =>
      prev.map((b) =>
        b.seq === msg.seq
          ? { ...b, commentary: msg.commentary, aiGenerated: true }
          : b,
      ),
    );
  }, []);

  const handleChat = useCallback((msg) => {
    setChat((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      return [...prev.slice(-79), msg];
    });
  }, []);

  const handlePredictionScored = useCallback(
    (msg) => {
      loadMyPredictions();
      if (user) {
        const mine = (msg.scored || []).find((s) => s.userId === user.id);
        if (mine) {
          pushToast(
            `Over ${mine.over} scored! Actual: ${mine.actualRuns} (${mine.actualBucket}) · You won +${mine.points} pts!`,
            mine.points > 0 ? 'success' : 'info',
          );
        }
      }
    },
    [loadMyPredictions, pushToast, user],
  );

  const handleSummary = useCallback((summary) => {
    if (!summary) return;
    setSummaries((prev) => {
      const filtered = prev.filter((s) => s.innings !== summary.innings);
      return [...filtered, summary].sort((a, b) => a.innings - b.innings);
    });
    pushToast(`Innings ${summary.innings} AI Summary ready (3 highlights)`, 'success');
  }, [pushToast]);

  const handleReset = useCallback((msg) => {
    if (msg.cycle) lastCycleRef.current = Number(msg.cycle);
    if (msg.scoreboard) setScoreboard(msg.scoreboard);
    setBalls([]);
    setSummaries([]);
    pushToast(`New match (#${msg.cycle}) underway — sync stays monotonic at #${msg.lastSeq}`, 'info');
  }, [pushToast]);

  const handleSimStatus = useCallback((msg) => {
    setIsPaused(Boolean(msg.isPaused));
  }, []);

  const { status: wsStatus, lastSeq, replayedCount, instanceId } = useMatchSocket({
    matchId: activeMatchId,
    initialLastSeq,
    onSnapshot: handleSnapshot,
    onBall: handleBall,
    onCommentary: handleCommentary,
    onChat: handleChat,
    onLeaderboard: setLeaderboard,
    onPredictionScored: handlePredictionScored,
    onSummary: handleSummary,
    onReset: handleReset,
    onSimStatus: handleSimStatus,
  });

  // Also refresh full scorecard data lazily when opening Scorecard tab (for complete batters/bowlers tables)
  useEffect(() => {
    if (activeTab === 'scorecard') {
      api
        .getMatch(activeMatchId)
        .then((snap) => {
          setScoreboard(snap.scoreboard);
          cacheSnapshot(activeMatchId, snap);
        })
        .catch(() => {});
    }
  }, [activeTab, activeMatchId]);

  const handleLogin = async (creds) => {
    const res = await api.login(creds);
    saveAuth(res.token, res.user);
    setUser(res.user);
    pushToast(`Welcome back, ${res.user.name}!`, 'success');
  };

  const handleSignup = async (creds) => {
    const res = await api.signup(creds);
    saveAuth(res.token, res.user);
    setUser(res.user);
    pushToast(`Account created — welcome, ${res.user.name}!`, 'success');
  };

  const handleLogout = () => {
    saveAuth('', null);
    setUser(null);
    setMyPredictions([]);
    if (activeTab === 'admin') setActiveTab('commentary');
    pushToast('Signed out.', 'info');
  };

  const handleTogglePush = async () => {
    if (!pushSupported) return;
    if (pushEnabled) {
      setPushEnabled(false);
      try {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await api.unsubscribePush(sub.endpoint).catch(() => {});
          await sub.unsubscribe().catch(() => {});
        }
      } catch {
        // ignore
      }
      pushToast('Wicket push alerts muted.', 'info');
      return;
    }

    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        pushToast('Notification permission denied in browser settings.', 'error');
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const { publicKey } = await api.getPushPublicKey();
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
      await api.subscribePush(sub.toJSON(), activeMatchId);
      setPushEnabled(true);
      pushToast('Wicket push notifications enabled!', 'success');
    } catch {
      // Fall back to in-tab Notification API gracefully
      setPushEnabled(true);
      pushToast('In-browser wicket alerts enabled!', 'success');
    }
  };

  const handleSubmitPrediction = async (payload) => {
    await api.submitPrediction(activeMatchId, payload);
    await loadMyPredictions();
    pushToast(`Prediction saved for Inn ${payload.innings}, Over ${payload.over}!`, 'success');
  };

  const isAdmin = user?.role === 'admin';
  const tabs = isAdmin ? [...TAB_ITEMS, { id: 'admin', label: 'Admin', icon: Shield }] : TAB_ITEMS;

  const handleTabKeyDown = (e) => {
    const idx = tabs.findIndex((t) => t.id === activeTab);
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActiveTab(tabs[(idx + 1) % tabs.length].id);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveTab(tabs[(idx - 1 + tabs.length) % tabs.length].id);
    }
  };

  const themeVars = getThemeVars(scoreboard?.battingShort);
  const latestBall = balls.length > 0 ? balls[balls.length - 1] : null;

  const handleToggleSfx = () => {
    setSfxEnabled((prev) => {
      const next = !prev;
      if (next) {
        playMatchSound('six');
        pushToast('Stadium crowd SFX ON (4 / 6 / W cheers & gasps)', 'success');
      } else {
        pushToast('Crowd sound effects muted.', 'info');
      }
      return next;
    });
  };

  return (
    <div className="app-shell" style={themeVars}>
      <Header
        status={usingOfflineCache ? 'offline' : wsStatus}
        lastSeq={lastSeq}
        user={user}
        pushEnabled={pushEnabled}
        pushSupported={pushSupported}
        sfxEnabled={sfxEnabled}
        onToggleSfx={handleToggleSfx}
        onTogglePush={handleTogglePush}
        onOpenAuth={() => setAuthOpen(true)}
        onLogout={handleLogout}
      />

      <BroadcastTicker scoreboard={scoreboard} lastBall={latestBall} />

      <div className="toast-stack" aria-live="assertive" aria-atomic="true">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.type}`}>
            {t.text}
          </div>
        ))}
      </div>

      <main id="main-content" className="container">
        {matches.length > 0 && (
          <div className="match-strip" role="tablist" aria-label="Available matches">
            {matches.map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={m.id === activeMatchId}
                className={`match-pill ${m.id === activeMatchId ? 'active' : ''}`}
                onClick={() => setActiveMatchId(m.id)}
              >
                {m.autoSim && <span className="pulse-dot" style={{ color: 'var(--crimson-bright)' }} aria-hidden="true" />}
                <span>{m.shortTitle}</span>
                <span className="match-pill-score">
                  {m.scoreboard?.runs ?? 0}/{m.scoreboard?.wickets ?? 0}
                </span>
              </button>
            ))}
          </div>
        )}

        {usingOfflineCache && (
          <div className="banner offline" role="status">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <WifiOff size={15} />
              Offline mode — showing cached scorecard from {cachedAt ? new Date(cachedAt).toLocaleTimeString() : 'earlier'}. Will auto-reconnect &amp; replay missed balls when online.
            </span>
          </div>
        )}

        {replayedCount > 0 && (
          <div className="banner replay" role="status">
            <span>Reconnected cleanly — replayed {replayedCount} missed ball{replayedCount === 1 ? '' : 's'} in order before live updates!</span>
          </div>
        )}

        {loadError && !scoreboard && (
          <div className="banner error" role="alert">
            <span>{loadError}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => loadMatch(activeMatchId)}>
              <RefreshCw size={13} /> Retry
            </button>
          </div>
        )}

        <Scoreboard
          scoreboard={loadingMatch && !scoreboard ? null : scoreboard}
          lastSeq={lastSeq}
          eventFx={eventFx}
          isPaused={isPaused}
        />

        <div className="desktop-tabs" role="tablist" aria-label="Match views" onKeyDown={handleTabKeyDown}>
          {tabs.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={activeTab === item.id}
                className={`tab-btn ${activeTab === item.id ? 'active' : ''}`}
                onClick={() => setActiveTab(item.id)}
              >
                <Icon size={15} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="main-content" role="tabpanel">
          {activeTab === 'commentary' && (
            <CommentaryTab balls={balls} summaries={summaries} leaderboard={leaderboard} />
          )}
          {activeTab === 'predict' && (
            <PredictTab
              scoreboard={scoreboard}
              user={user}
              leaderboard={leaderboard}
              myPredictions={myPredictions}
              onSubmitPrediction={handleSubmitPrediction}
              onOpenAuth={() => setAuthOpen(true)}
            />
          )}
          {activeTab === 'chat' && (
            <ChatTab
              messages={chat}
              user={user}
              onSendChat={(text) => api.sendChat(activeMatchId, text)}
              onOpenAuth={() => setAuthOpen(true)}
            />
          )}
          {activeTab === 'ask' && (
            <AskTab onAskMatch={(q) => api.askMatch(activeMatchId, q)} />
          )}
          {activeTab === 'scorecard' && <ScorecardTab scoreboard={scoreboard} />}
          {activeTab === 'admin' && isAdmin && (
            <AdminTab
              matchId={activeMatchId}
              isPaused={isPaused}
              instanceId={instanceId}
              onSimulate={(payload) => api.simulate(activeMatchId, payload)}
            />
          )}
        </div>

        <footer className="site-footer">
          Krikbuzz Live · Match Centre · Live scores, over predictions &amp; verified stats
          {instanceId ? ` · ${instanceId}` : ''}
        </footer>
      </main>

      <MobileNav activeTab={activeTab} onChangeTab={setActiveTab} isAdmin={isAdmin} />

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onLogin={handleLogin}
        onSignup={handleSignup}
      />
    </div>
  );
}
