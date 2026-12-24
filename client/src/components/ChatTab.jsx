import { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, ShieldAlert } from 'lucide-react';

export function ChatTab({ messages, user, onSendChat, onOpenAuth }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const [remaining, setRemaining] = useState(5);
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    const clean = text.trim();
    if (!clean || sending) return;

    setSending(true);
    setError(null);
    try {
      const res = await onSendChat(clean);
      setText('');
      if (typeof res?.rateLimitRemaining === 'number') {
        setRemaining(res.rateLimitRemaining);
      }
    } catch (err) {
      setError({
        status: err.status,
        message: err.message,
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="card card-pad" aria-label="Realtime fan chat">
      <div className="section-header">
        <h2 className="section-title">
          <MessageSquare size={16} color="#34d399" aria-hidden="true" />
          Live Fan Chat
        </h2>
        <span className="muted tabular" style={{ fontSize: '0.74rem' }}>
          Rate limit: 5 / 10s · AI moderated ({remaining} left)
        </span>
      </div>

      <div className="chat-window" role="log" aria-live="polite" aria-label="Fan chat messages">
        {messages.length === 0 ? (
          <div className="empty-state" style={{ margin: 'auto' }}>
            Quiet in the stands! Cheer your team or drop a prediction take.
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={`chat-msg ${user?.id === m.userId ? 'mine' : ''}`}>
              <div className="chat-msg-head">
                <strong style={{ color: user?.id === m.userId ? 'var(--emerald-bright)' : 'var(--sky)' }}>
                  {m.userName}
                </strong>
                <span>
                  {m.createdAt
                    ? new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                    : ''}
                </span>
              </div>
              <div>{m.text}</div>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <div className="banner error" role="alert" style={{ marginBottom: 10 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <ShieldAlert size={15} />
            <span>
              {error.status === 422 && <strong>Blocked (HTTP 422): </strong>}
              {error.status === 429 && <strong>Rate limited (HTTP 429): </strong>}
              {error.message}
            </span>
          </span>
        </div>
      )}

      <form className="chat-form" onSubmit={handleSubmit}>
        <label htmlFor="chat-input" className="sr-only">Chat message</label>
        <input
          id="chat-input"
          className="text-input"
          type="text"
          maxLength={500}
          placeholder={user ? 'Say something about the match…' : 'Sign in to join fan chat…'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={sending}
        />
        <button type="submit" className="btn btn-primary" disabled={sending || (user && !text.trim())}>
          <Send size={15} aria-hidden="true" />
          <span>{user ? 'Send' : 'Sign in'}</span>
        </button>
      </form>
    </section>
  );
}
