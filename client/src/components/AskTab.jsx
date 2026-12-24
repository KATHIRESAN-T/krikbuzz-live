import { useRef, useState } from 'react';
import { Mic, MicOff, Send, ShieldCheck, Sparkles, Volume2, VolumeX } from 'lucide-react';

const QUICK_PROMPTS = [
  'Who is the top scorer?',
  'Who took the most wickets?',
  'What is the current run rate and target?',
  'How many sixes and fours?',
  'What happened on the last ball?',
  'What is the weather at the stadium?',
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
      setVoiceNote('Voice input is not supported in this browser — try Chrome or Edge, or type your question.');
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
      setVoiceNote('Listening… ask your cricket question!');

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
        setVoiceNote('Could not capture audio. Please check microphone permission.');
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
    <section className="card card-pad" aria-label="Ask the match AI analyst">
      <div className="section-header">
        <h2 className="section-title">
          <Sparkles size={16} color="#38bdf8" aria-hidden="true" />
          Ask the Match (Grounded AI + Voice)
        </h2>
        <button
          type="button"
          className={`icon-btn ${ttsEnabled ? 'active' : ''}`}
          onClick={() => setTtsEnabled((v) => !v)}
          aria-label={ttsEnabled ? 'Mute spoken answers' : 'Read AI answers aloud'}
          aria-pressed={ttsEnabled}
          title={ttsEnabled ? 'Voice readout ON' : 'Voice readout OFF'}
        >
          {ttsEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
        </button>
      </div>

      <p className="muted" style={{ marginTop: 0, marginBottom: 10 }}>
        Answers strictly from stored ball-by-ball database facts. Every number is verified — questions outside the match data are refused honestly.
      </p>

      <div className="chip-row" aria-label="Suggested questions">
        {QUICK_PROMPTS.map((q) => (
          <button key={q} type="button" className="prompt-chip" onClick={() => ask(q)} disabled={loading}>
            {q}
          </button>
        ))}
      </div>

      <div className="chat-window" style={{ height: 300 }} role="log" aria-live="polite">
        {history.length === 0 ? (
          <div className="empty-state" style={{ margin: 'auto' }}>
            Tap a suggested question, type your own, or press the <strong>Mic</strong> button to ask with your voice.
          </div>
        ) : (
          history.map((item) => (
            <div key={item.id} className={`chat-msg ${item.role === 'user' ? 'mine' : ''}`}>
              <div className="chat-msg-head">
                <strong>{item.role === 'user' ? 'You' : 'Krikbuzz Analyst'}</strong>
                {item.role === 'ai' && (
                  <span
                    className="ai-chip"
                    style={
                      item.refused
                        ? { background: 'rgba(245,158,11,0.16)', color: '#fbbf24', borderColor: 'rgba(245,158,11,0.35)' }
                        : undefined
                    }
                  >
                    <ShieldCheck size={9} />
                    {item.refused ? 'Refused · No hallucination' : `Grounded · ${item.source}`}
                  </span>
                )}
              </div>
              <div>{item.text}</div>
              {item.factsSummary && (
                <div className="muted tabular" style={{ fontSize: '0.68rem', marginTop: 4 }}>
                  Verified snapshot: {item.factsSummary.score} ({item.factsSummary.overs} ov, {item.factsSummary.totalBallsRecorded} balls)
                </div>
              )}
            </div>
          ))
        )}
        {loading && <div className="muted" style={{ fontSize: '0.8rem' }}>Checking verified match stats…</div>}
      </div>

      {voiceNote && (
        <div className="muted" role="status" style={{ fontSize: '0.76rem', marginBottom: 8, color: 'var(--sky)' }}>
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
          placeholder="Ask e.g. Who is the top scorer?"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          disabled={loading}
        />
        <button
          type="button"
          className={`icon-btn mic-btn ${listening ? 'recording' : ''}`}
          onClick={toggleVoice}
          aria-label={listening ? 'Stop voice input' : 'Ask with voice'}
          title="Voice Ask the Match (en-IN)"
        >
          {listening ? <MicOff size={16} /> : <Mic size={16} />}
        </button>
        <button type="submit" className="btn btn-primary" disabled={loading || !question.trim()}>
          <Send size={15} aria-hidden="true" />
          <span>Ask</span>
        </button>
      </form>
    </section>
  );
}
