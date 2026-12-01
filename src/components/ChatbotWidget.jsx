import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  FiSend,
  FiClock,
  FiPlus,
  FiChevronDown,
  FiMessageSquare,
  FiMoon,
  FiSun,
  FiX
} from 'react-icons/fi';
import { RevealText, TypingDots } from './ChatParts';
import '../styles/Dashboard.css';
import '../styles/ChatbotWidget.css';
import '../styles/Chatbotanimations.css';

const STORAGE_KEY = 'vantage_ai_questions_history_v2';
const MAX_PROJECT_BUTTONS = 4;
const MAX_SAVED_MESSAGES = 80;
const MAX_CHAR_COUNT = 2000;
const OPEN_INTENT = /\b(buka|open|masuk ke|pergi ke|go to)\b/;

const norm = (s) => String(s || '').toLowerCase().trim();
const getName = (p) => p.projectName || p.name || p.title || '';
const nowTime = () =>
  new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).replace(':', '.');

const dedupeByName = (list) => {
  const seen = new Set();
  return list.filter((p) => {
    const key = norm(getName(p));
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const isDelayed = (p) =>
  norm(p.statusType) === 'delayed' ||
  norm(p.status).includes('delay') ||
  norm(p.displayStatus).includes('delay');

const makeGreeting = () => ({
  id: 1,
  sender: 'bot',
  text: 'Halo! Saya Vantage AI Assistant. Pilih prompt di bawah atau tanyakan apa saja mengenai status, jadwal, dan detail proyek.',
  time: nowTime()
});

const loadMessages = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (Array.isArray(saved) && saved.length > 0) return saved;
  } catch (e) {
    // abaikan jika storage tidak tersedia
  }
  return [makeGreeting()];
};

const saveMessages = (msgs) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(msgs.slice(-MAX_SAVED_MESSAGES)));
  } catch (e) {
    // abaikan jika storage penuh atau diblokir
  }
};

const ChatbotWidget = ({
  commercialProjects = [],
  nonCommercialProjects = [],
  onSelectProject,
  userName = 'User',
  userAvatar = 'https://via.placeholder.com/40'
}) => {
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('vantage_theme') === 'dark');

  useEffect(() => {
    localStorage.setItem('vantage_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  const allProjects = useMemo(
    () => [
      ...commercialProjects.map((p) => ({ ...p, category: 'Commercial' })),
      ...nonCommercialProjects.map((p) => ({ ...p, category: 'Non-Commercial' }))
    ],
    [commercialProjects, nonCommercialProjects]
  );

  const [selectedSource, setSelectedSource] = useState('All Sources');
  const [isHistoryOpen, setIsHistoryOpen] = useState(true);

  const scopedProjects = useMemo(() => {
    if (selectedSource === 'Commercial') {
      return allProjects.filter((p) => norm(p.category) === 'commercial');
    }
    if (selectedSource === 'Non-Commercial') {
      return allProjects.filter((p) => norm(p.category) === 'non-commercial');
    }
    if (selectedSource === 'Delayed Only') {
      return allProjects.filter(isDelayed);
    }
    return allProjects;
  }, [allProjects, selectedSource]);

  const uniqueProjects = useMemo(() => dedupeByName(scopedProjects), [scopedProjects]);

  const projectByName = useMemo(() => {
    const map = new Map();
    dedupeByName(allProjects).forEach((p) => map.set(norm(getName(p)), p));
    return map;
  }, [allProjects]);

  const [messages, setMessages] = useState(loadMessages);
  const [inputMessage, setInputMessage] = useState('');
  const [pending, setPending] = useState(0);
  const [sendFx, setSendFx] = useState(false);

  const chatEndRef = useRef(null);
  const messageRowRefs = useRef(new Map());
  const inputRef = useRef(null);
  const timers = useRef(new Set());
  const idRef = useRef(Date.now());
  const initialCount = useRef(messages.length);

  const nextId = () => {
    idRef.current += 1;
    return idRef.current;
  };

  const later = (fn, ms) => {
    const id = setTimeout(() => {
      timers.current.delete(id);
      fn();
    }, ms);
    timers.current.add(id);
  };

  useEffect(() => {
    const pendingTimers = timers.current;
    return () => pendingTimers.forEach((id) => clearTimeout(id));
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, pending]);

  useEffect(() => {
    saveMessages(messages);
  }, [messages]);

  const questionHistory = useMemo(() => {
    return messages
      .filter((m) => m.sender === 'user')
      .map((m, index) => ({
        id: m.id,
        number: index + 1,
        text: m.text,
        time: m.time,
        source: m.source || 'All Sources'
      }));
  }, [messages]);

  const handleJumpToMessage = (msgId) => {
    const el = messageRowRefs.current.get(msgId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleNewChat = () => {
    const fresh = [makeGreeting()];
    initialCount.current = fresh.length;
    setMessages(fresh);
    setInputMessage('');
    saveMessages(fresh);
  };

  const promptChips = useMemo(() => {
    const chips = [
      'Daftar proyek',
      'Proyek yang delayed',
      'Cek status & target end'
    ];
    if (uniqueProjects[0]) {
      chips.push(`Detail ${getName(uniqueProjects[0])}`);
    }
    return chips;
  }, [uniqueProjects]);

  const findProjects = (q) => {
    if (q.length < 2) return [];
    let hits = uniqueProjects.filter((p) => q.includes(norm(getName(p))));
    if (hits.length === 0) hits = uniqueProjects.filter((p) => norm(getName(p)).includes(q));
    return hits.filter(
      (p) => !hits.some((o) => o !== p && norm(getName(o)).includes(norm(getName(p))))
    );
  };

  const generateBotReply = (query, sourceLabel) => {
    const q = norm(query);
    const hint = onSelectProject ? '\n\nKlik tombol di bawah untuk membuka detail proyek.' : '';
    const sourceInfo = sourceLabel !== 'All Sources' ? ` (${sourceLabel})` : '';

    const greetings = ['woy', 'hai', 'halo', 'p', 'ping', 'tes', 'pagi', 'siang', 'sore', 'malam', 'hey'];
    if (greetings.some((word) => q === word || q.startsWith(word + ' '))) {
      return {
        text: `Halo! Ada yang bisa saya bantu${sourceInfo}?\n\nKamu bisa ketik "daftar proyek", tanya "proyek yang delayed", atau langsung ketik nama proyeknya.`,
        projects: []
      };
    }

    if (
      q.includes('daftar') ||
      q.includes('semua proyek') ||
      q.includes('list project') ||
      q.includes('ada proyek apa') ||
      q.includes('status & target')
    ) {
      if (uniqueProjects.length === 0) {
        return {
          text: `Saat ini belum ada data proyek yang tampil${sourceInfo}. Pastikan data proyek sudah termuat atau pilih source "All Sources".`,
          projects: []
        };
      }

      const projectList = uniqueProjects
        .map((p, idx) => {
          const target = p.plannedEnd || p.planEnd || p.due || '-';
          return `${idx + 1}. ${getName(p)} (${p.category}) - [${p.displayStatus || p.status}] • Target: ${target}`;
        })
        .join('\n');

      return {
        text: `Daftar proyek${sourceInfo}:\n\n${projectList}\n\nKetik nama proyek untuk melihat detail lengkapnya!`,
        projects: []
      };
    }

    if (q.includes('delayed') || q.includes('terlambat') || q.includes('delay')) {
      const delayed = dedupeByName(scopedProjects.filter(isDelayed));
      if (delayed.length === 0) {
        return {
          text: `Tidak ada proyek yang delayed saat ini${sourceInfo}. Semua berjalan tepat waktu!`,
          projects: []
        };
      }

      const list = delayed
        .map((p) => `• ${getName(p)} (${p.category}) - Target: ${p.plannedEnd || p.planEnd || '-'}`)
        .join('\n');
      return {
        text: `Terdapat ${delayed.length} proyek berstatus Delayed${sourceInfo}:\n${list}${hint}`,
        projects: delayed.slice(0, MAX_PROJECT_BUTTONS)
      };
    }

    const matches = findProjects(q);

    if (matches.length === 1) {
      const p = matches[0];
      const autoOpen = OPEN_INTENT.test(q) && typeof onSelectProject === 'function';
      const detail = `📌 Detail Proyek "${getName(p)}":\n• Kategori: ${p.category}\n• Status: ${p.displayStatus || p.status}\n• Phase: ${p.phase || '-'}\n• Plan Start: ${p.plannedStart || p.planStart || '-'}\n• Target End: ${p.plannedEnd || p.planEnd || p.due || '-'}\n• PM: ${p.pm || 'Belum diatur'}`;
      return {
        text: autoOpen ? `Oke, saya buka detail proyek "${getName(p)}" sekarang...\n\n${detail}` : `${detail}${hint}`,
        projects: [p],
        autoOpen
      };
    }

    if (matches.length > 1) {
      const list = matches
        .slice(0, MAX_PROJECT_BUTTONS)
        .map((p) => `• ${getName(p)} (${p.category}) - [${p.displayStatus || p.status}]`)
        .join('\n');
      return {
        text: `Saya menemukan ${matches.length} proyek yang cocok:\n${list}${hint}`,
        projects: matches.slice(0, MAX_PROJECT_BUTTONS)
      };
    }

    const availableNames = uniqueProjects.slice(0, 5).map(getName).join(', ');
    return {
      text: `Saya mencatat pertanyaanmu tentang "${query}"${sourceInfo}.\n\nCoba ketik nama proyek seperti ${availableNames || 'Vantage'} atau ketik "daftar proyek" untuk melihat ringkasan data.`,
      projects: []
    };
  };

  const sendMessage = (raw) => {
    const text = String(raw || '').trim().slice(0, MAX_CHAR_COUNT);
    if (!text) return;

    const msgId = nextId();
    const activeSource = selectedSource;

    setMessages((prev) => [
      ...prev,
      { id: msgId, sender: 'user', text, time: nowTime(), source: activeSource }
    ]);
    setInputMessage('');

    setSendFx(true);
    later(() => setSendFx(false), 600);

    setPending((n) => n + 1);
    const reply = generateBotReply(text, activeSource);
    const delay = Math.min(1200, 450 + reply.text.length * 2);

    later(() => {
      setMessages((prev) => [
        ...prev,
        {
          id: nextId(),
          sender: 'bot',
          text: reply.text,
          time: nowTime(),
          projectNames: reply.projects.map(getName)
        }
      ]);
      setPending((n) => Math.max(0, n - 1));

      if (reply.autoOpen && onSelectProject) {
        later(() => onSelectProject(reply.projects[0]), 1000);
      }
    }, delay);

    if (inputRef.current) inputRef.current.focus();
  };

  const scrollWhileRevealing = () => {
    chatEndRef.current?.scrollIntoView({ block: 'end' });
  };

  const isFreshConversation = messages.length === 1 && pending === 0;

  return (
    <main className="chatbot-page-container" data-theme={darkMode ? 'dark' : 'light'}>
      <header className="chatbot-top-bar">
        <div className="chatbot-brand-meta">
          <div className="chatbot-brand-badge">VANTAGE AI</div>
          <span className="chatbot-status-pill">● Online</span>
          <span className="chatbot-history-count">
            {questionHistory.length} riwayat pertanyaan
          </span>
        </div>

        <div className="chatbot-top-actions">
          <button
            type="button"
            className={`chatbot-toolbar-btn ${isHistoryOpen ? 'active' : ''}`}
            onClick={() => setIsHistoryOpen((prev) => !prev)}
            title="Tampilkan / Sembunyikan Riwayat Pertanyaan"
          >
            <FiClock size={14} />
            <span>Riwayat ({questionHistory.length})</span>
          </button>

          <button
            type="button"
            className="chatbot-toolbar-btn"
            onClick={handleNewChat}
            title="Mulai Percakapan Baru"
          >
            <FiPlus size={14} />
            <span>New Chat</span>
          </button>

          <button
            type="button"
            className="notification-bell"
            onClick={() => setDarkMode((prev) => !prev)}
            title={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label="Toggle Theme"
          >
            {darkMode ? <FiSun className="bell-icon" /> : <FiMoon className="bell-icon" />}
          </button>

          <div className="chatbot-user-chip">
            <span>{userName}</span>
            <img src={userAvatar} alt={userName} />
          </div>
        </div>
      </header>

      <div className={`chatbot-workspace ${isHistoryOpen ? 'with-history' : 'full-width'}`}>
        <section className="chatbot-card">
          <div className="chatbot-message-body">
            {isFreshConversation && (
              <div className="ai-welcome-hero">
                <div className="ai-welcome-icon" aria-hidden="true">
                  <FiMessageSquare size={22} />
                </div>
                <h1 className="ai-welcome-title">Talk Data to Vantage AI</h1>
                <p className="ai-welcome-subtitle">
                  Pilih prompt di bawah atau ajukan pertanyaan seputar daftar proyek, status delayed, dan jadwal.
                </p>

                <div className="ai-prompt-grid">
                  {promptChips.map((label, i) => (
                    <button
                      key={label}
                      type="button"
                      className="vantage-chip"
                      style={{ animationDelay: `${200 + i * 80}ms` }}
                      onClick={() => sendMessage(label)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg, idx) => {
              const isNew = idx >= initialCount.current;
              const isBot = msg.sender === 'bot';
              const projects = (msg.projectNames || [])
                .map((name) => projectByName.get(norm(name)))
                .filter(Boolean);

              return (
                <div
                  key={msg.id}
                  ref={(el) => {
                    if (el) messageRowRefs.current.set(msg.id, el);
                    else messageRowRefs.current.delete(msg.id);
                  }}
                  className={`chat-message-row ${msg.sender}`}
                >
                  <div className={`chat-bubble ${msg.sender}${isNew ? ' vantage-anim' : ''}`}>
                    {!isBot && msg.source && msg.source !== 'All Sources' && (
                      <span className="chat-source-tag">{msg.source}</span>
                    )}
                    <p>
                      {isBot ? (
                        <RevealText text={msg.text} animate={isNew} onProgress={scrollWhileRevealing} />
                      ) : (
                        msg.text
                      )}
                    </p>

                    {isBot && onSelectProject && projects.length > 0 && (
                      <div className="vantage-actions">
                        {projects.map((p) => (
                          <button
                            key={norm(getName(p))}
                            type="button"
                            className="vantage-open-btn"
                            title={`Buka detail ${getName(p)}`}
                            onClick={() => onSelectProject(p)}
                          >
                            Buka detail: {getName(p)}
                          </button>
                        ))}
                      </div>
                    )}

                    <span className="chat-time">{msg.time}</span>
                  </div>
                </div>
              );
            })}

            {pending > 0 && (
              <div className="chat-message-row bot">
                <div
                  className="chat-bubble bot vantage-anim"
                  role="status"
                  aria-label="Asisten sedang mengetik"
                >
                  <TypingDots />
                </div>
              </div>
            )}

            <div ref={chatEndRef} />
          </div>

          <div className="chatbot-input-area">
            <div className="ai-composer-box">
              <input
                ref={inputRef}
                type="text"
                placeholder="Ask AI a question about projects, status, or schedule..."
                value={inputMessage}
                maxLength={MAX_CHAR_COUNT}
                onChange={(e) => setInputMessage(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && sendMessage(inputMessage)}
                className="ai-composer-input"
              />

              <div className="ai-composer-bottom">
                <div className="ai-source-pill">
                  <select
                    aria-label="Select source"
                    value={selectedSource}
                    onChange={(e) => setSelectedSource(e.target.value)}
                    className="ai-source-select"
                  >
                    <option value="All Sources">All Sources</option>
                    <option value="Commercial">Commercial</option>
                    <option value="Non-Commercial">Non-Commercial</option>
                    <option value="Delayed Only">Delayed Only</option>
                  </select>
                  <FiChevronDown size={13} className="ai-source-chevron" />
                </div>

                <div className="ai-composer-right">
                  <span className="ai-char-counter">
                    {inputMessage.length}/{MAX_CHAR_COUNT}
                  </span>
                  <button
                    type="button"
                    className={`chatbot-send-btn${sendFx ? ' is-sending' : ''}`}
                    aria-label="Kirim pesan"
                    onClick={() => sendMessage(inputMessage)}
                  >
                    <FiSend size={16} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {isHistoryOpen && (
          <aside className="ai-history-panel" aria-label="Riwayat Pertanyaan AI">
            <div className="ai-history-header">
              <div>
                <h3>Riwayat Pertanyaan</h3>
                <p>Klik pertanyaan untuk melompat ke chat</p>
              </div>
              <button
                type="button"
                className="ai-history-close-btn"
                onClick={() => setIsHistoryOpen(false)}
                aria-label="Tutup panel riwayat"
              >
                <FiX size={15} />
              </button>
            </div>

            <div className="ai-history-list">
              {questionHistory.length === 0 ? (
                <div className="ai-history-empty">
                  Belum ada pertanyaan yang tercatat. Mulai ketik atau pilih prompt di sebelah kiri.
                </div>
              ) : (
                questionHistory.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="ai-history-item"
                    onClick={() => handleJumpToMessage(item.id)}
                  >
                    <div className="ai-history-meta">
                      <span className="ai-history-index">#{item.number}</span>
                      <span className="ai-history-time">{item.time}</span>
                    </div>
                    <p className="ai-history-query">{item.text}</p>
                    {item.source && item.source !== 'All Sources' && (
                      <span className="ai-history-badge">{item.source}</span>
                    )}
                  </button>
                ))
              )}
            </div>
          </aside>
        )}
      </div>
    </main>
  );
};

export default ChatbotWidget;