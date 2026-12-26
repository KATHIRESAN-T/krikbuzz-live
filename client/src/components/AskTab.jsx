import { useRef, useState } from 'react';
import { Mic, MicOff, Send, ShieldCheck, Volume2, VolumeX } from 'lucide-react';

const QUICK_PROMPTS = [
  'Who is the top scorer?',
  'Who has the higher win probability?',
  'Projected score & required rate?',
  'Compare both innings stats',
  'Who is yet to bat?',
  'Intha match la yaaru top scorer?',
];

export function AskTab({ onAskMatch }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [history, setHistory] = useState([]);
  const [voiceNote, setVoiceNote] = useState('');
  const recognitionRef = useRef(null);

  const speak = (text) => {
    if (!ttsEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'en-IN';
      utter.rate = 1.05;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore TTS errors
    }
  };

  const ask = async (rawQ) => {
    const clean = String(rawQ || '').trim();
    if (!clean || loading) return;
    setLoading(true);
    setVoiceNote('');
    setQuestion('');
    setHistory((prev) => [...prev, { id: `q-${Date.now()}`, role: 'user', text: clean }]);
    try {
      const res = await onAskMatch(clean);
      setHistory((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'ai',
          text: res.answer,
          refused: Boolean(res.refused),
          source: res.source || 'facts-engine',
          factsSummary: res.factsSummary,
        },
      ]);
      speak(res.answer);
    } catch (err) {
      setHistory((prev) => [
        ...prev,
        { id: `e-${Date.now()}`, role: 'ai', text: err.message || 'Unable to answer right now.', refused: true, source: 'error' },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const toggleVoice = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setVoiceNote('Voice input is not supported in this browser — try Chrome or Edge, or type below.');
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    try {
      const rec = new SpeechRecognition();
      rec.lang = 'en-IN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      recognitionRef.current = rec;
      setListening(true);
      setVoiceNote('Listening… ask anything about this match.');

      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        setListening(false);
        if (transcript) {
          setVoiceNote(`Heard: "${transcript}"`);
          ask(transcript);
        }
      };
      rec.onerror = () => {
        setListening(false);
        setVoiceNote('Could not capture audio. Check microphone permission.');
      };
      rec.onend = () => {
        setListening(false);
      };
      rec.start();
    } catch {
      setListening(false);
      setVoiceNote('Unable to start microphone.');
    }
  };

  return (
    <section className="card card-pad" aria-label="Ask the match stats desk">
      <div className="section-header">
        <h2 className="section-title">Ask the Match</h2>
        <button
          type="button"
          className={`icon-btn ${ttsEnabled ? 'active' : ''}`}
          onClick={() => setTtsEnabled((v) => !v)}
          aria-label={ttsEnabled ? 'Mute spoken answers' : 'Read answers aloud'}
          aria-pressed={ttsEnabled}
          title={ttsEnabled ? 'Read aloud ON' : 'Read answers aloud'}
        >
          {ttsEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
        </button>
      </div>

      <p className="muted" style={{ marginTop: 0, marginBottom: 12 }}>
        Ask anything about this match, players, comparisons, win %, projected score, or squad — in English, Tanglish, Tamil, or Hindi. Every stat is checked against live match data.
      </p>

      <div className="chip-row" aria-label="Quick questions">
        {QUICK_PROMPTS.map((q) => (
          <button key={q} type="button" className="prompt-chip" onClick={() => ask(q)} disabled={loading}>
            {q}
          </button>
        ))}
      </div>

      <div className="chat-window" style={{ height: 300 }} role="log" aria-live="polite">
        {history.length === 0 ? (
          <div className="empty-state" style={{ margin: 'auto' }}>
            Pick a quick question above, type your own, or tap the <strong>Mic</strong> to ask by voice.
          </div>
        ) : (
          history.map((item) => (
            <div key={item.id} className={`chat-msg ${item.role === 'user' ? 'mine' : ''}`}>
              <div className="chat-msg-head">
                <strong>{item.role === 'user' ? 'You' : 'Stats Desk'}</strong>
                {item.role === 'ai' && (
                  <span className={`meta-chip ${item.refused ? 'gold' : 'ai'}`}>
                    <ShieldCheck size={10} />
                    {item.refused ? 'Out of scope' : `Verified · ${item.source}`}
                  </span>
                )}
              </div>
              <div>{item.text}</div>
              {item.factsSummary && (
                <div className="mono muted tabular" style={{ fontSize: '0.64rem', marginTop: 5 }}>
                  Snapshot: {item.factsSummary.score} ({item.factsSummary.overs} ov · {item.factsSummary.totalBallsRecorded} balls)
                </div>
              )}
            </div>
          ))
        )}
        {loading && <div className="muted" style={{ fontSize: '0.8rem' }}>Checking scorecard…</div>}
      </div>

      {voiceNote && (
        <div className="mono" role="status" style={{ fontSize: '0.72rem', marginBottom: 8, color: 'var(--team-bright)' }}>
          {voiceNote}
        </div>
      )}

      <form
        className="chat-form"
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
      >
        <label htmlFor="ask-input" className="sr-only">Ask a question about this match</label>
        <input
          id="ask-input"
          className="text-input"
          type="text"
          maxLength={300}
          placeholder="Ask anything in any language (e.g. Kohli stats / Yaaru win?)…"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          disabled={loading}
        />
        <button
          type="button"
          className={`icon-btn mic-btn ${listening ? 'recording' : ''}`}
          onClick={toggleVoice}
          aria-label={listening ? 'Stop voice input' : 'Ask with voice'}
          title="Voice input (en-IN)"
        >
          {listening ? <MicOff size={16} /> : <Mic size={16} />}
        </button>
        <button type="submit" className="btn btn-primary" disabled={loading || !question.trim()}>
          <Send size={14} aria-hidden="true" />
          <span>Ask</span>
        </button>
      </form>
    </section>
  );
}
