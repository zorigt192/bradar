import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { initAxonSimulation } from './engine/axonSimulation';

type ContextCategory = 'Мэдлэг' | 'Санах ой' | 'Даалгавар' | 'Санхүү' | 'Хэл' | 'Код';
type FilterTab = 'Бүгд' | ContextCategory;
type AppLanguage = 'mn' | 'en';

const FILTER_TABS: FilterTab[] = [
  'Бүгд',
  'Даалгавар',
  'Санах ой',
  'Мэдлэг',
  'Санхүү',
  'Хэл',
  'Код',
];

const ENTRY_CATEGORIES: ContextCategory[] = [
  'Санах ой',
  'Мэдлэг',
  'Санхүү',
  'Хэл',
  'Код',
];

const TAB_LABELS: Record<AppLanguage, Record<FilterTab, string>> = {
  mn: {
    Бүгд: 'Бүгд',
    Даалгавар: 'Даалгавар',
    'Санах ой': 'Санах ой',
    Мэдлэг: 'Мэдлэг',
    Санхүү: 'Санхүү',
    Хэл: 'Хэл',
    Код: 'Код',
  },
  en: {
    Бүгд: 'All',
    Даалгавар: 'Tasks',
    'Санах ой': 'Memory',
    Мэдлэг: 'Knowledge',
    Санхүү: 'Finance',
    Хэл: 'Language',
    Код: 'Code',
  },
};

const COPY = {
  mn: {
    pageTitle: 'BRADAR AI — Хувийн Туслах',
    subtitle: 'Хувийн туслах',
    indexBtn: (n: number) => `Векторжуулах (${n})`,
    indexingBtn: 'Индексжүүлж байна...',
    totalTitle: 'Нийт хадгалсан бичлэг',
    sectionMemory: 'Санах ой & Даалгавар',
    addTaskBtn: '+ Даалгавар',
    addMemoryBtn: '+ Санах ой',
    taskPlaceholder: 'Шинэ даалгавар...',
    titlePlaceholder: 'Гарчиг...',
    contentPlaceholder: 'Тэмдэглэл эсвэл дүрмийн агуулга...',
    cancel: 'Болих',
    save: 'Хадгалах',
    indexed: 'Векторжсон',
    pending: 'Хүлээгдэж буй',
    explainPrompt: (title: string) => `"${title}" бичлэгийн талаар дэлгэрэнгүй тайлбарлаж өгөөч.`,
    assistantTitle: 'BRADAR AI · Хувийн туслах',
    nameLabel: 'Нэр',
    nameSetup: 'Тохируулах',
    namePlaceholder: 'Таны нэр...',
    newChat: 'Шинэ яриа',
    mobileChat: 'Чат туслах',
    mobileMemory: (n: number) => `Санах ой (${n})`,
    welcomeTitle: (owner: string) =>
      `Сайн байна уу. Би ${owner === 'Таны' ? 'таны' : `${owner}-ийн`} хувийн AI туслах BRADAR AI байна.`,
    welcomeDesc:
      'Өдөр тутмын ажил, төлөвлөлт, судалгаа, бичиг баримт болон програмчлалын асуудлыг таны мэдлэгийн сан ба вектор хайлт (gemini-embedding-2) дээр тулгуурлан шийдвэрлэнэ.',
    youLabel: (owner: string) => (owner === 'Таны' ? 'Та' : owner),
    errorLabel: 'Алдаа',
    thinking: 'Мэдлэгийн сан болон өгөгдлийг шалгаж байна...',
    inputPlaceholder: 'Юу хийх, юу сануулах вэ...',
    send: 'Илгээх',
    starters: [
      'Өнөөдрийн даалгавар болон миний ажлын хэв маягийг шалгаад төлөвлөж өгөөч',
      'Санхүүгийн төсвийн дүрэм болон кодын стандартыг сангаас хайж тайлбарла',
      'Санах ойд хадгал: Маргааш 14:00 цагт шинэ AI төслийн уулзалттай',
      'Төслийн файлуудыг шалгаад бүтцийг нь товч танилцуул',
    ],
  },
  en: {
    pageTitle: 'BRADAR AI — Personal Assistant',
    subtitle: 'Personal assistant',
    indexBtn: (n: number) => `Index Vectors (${n})`,
    indexingBtn: 'Indexing...',
    totalTitle: 'Total stored records',
    sectionMemory: 'Memory & Tasks',
    addTaskBtn: '+ Task',
    addMemoryBtn: '+ Memory',
    taskPlaceholder: 'New task...',
    titlePlaceholder: 'Title...',
    contentPlaceholder: 'Note or rule content...',
    cancel: 'Cancel',
    save: 'Save',
    indexed: 'Indexed',
    pending: 'Pending',
    explainPrompt: (title: string) => `Please explain the "${title}" record in detail.`,
    assistantTitle: 'BRADAR AI · Personal Assistant',
    nameLabel: 'Name',
    nameSetup: 'Set name',
    namePlaceholder: 'Your name...',
    newChat: 'New Chat',
    mobileChat: 'Assistant',
    mobileMemory: (n: number) => `Memory (${n})`,
    welcomeTitle: (owner: string) =>
      `Hello. I am BRADAR AI, ${owner === 'Таны' ? 'your' : `${owner}'s`} personal AI assistant.`,
    welcomeDesc:
      'I help with daily work, planning, research, documentation, and programming using your personal knowledge base and semantic vector search (gemini-embedding-2).',
    youLabel: (owner: string) => (owner === 'Таны' ? 'You' : owner),
    errorLabel: 'Error',
    thinking: 'Checking knowledge base and workspace data...',
    inputPlaceholder: 'Ask a question, add a task, or save a memory...',
    send: 'Send',
    starters: [
      'Check my tasks and work schedule to plan today',
      'Search my knowledge base for financial budget rules and code standards',
      'Save to memory: New AI project review meeting tomorrow at 14:00',
      'Inspect the workspace files and summarize the project structure',
    ],
  },
} as const;

interface KnowledgeItem {
  id: string;
  category: ContextCategory;
  title: string;
  content: string;
  createdAt: string;
  indexed: boolean;
}

interface TaskItem {
  id: string;
  title: string;
  dueDate: string;
  done: boolean;
  createdAt: string;
}

interface ToolTraceStep {
  name: string;
  args: Record<string, unknown>;
  result: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  toolTrace?: ToolTraceStep[];
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  const [sessionId] = useState(() => `bradar-${Math.random().toString(36).slice(2, 10)}`);
  const [language, setLanguage] = useState<AppLanguage>('mn');
  const [ownerName, setOwnerName] = useState('Таны');
  const [editingOwner, setEditingOwner] = useState(false);
  const [ownerDraft, setOwnerDraft] = useState('');
  const [activeTab, setActiveTab] = useState<FilterTab>('Бүгд');
  const [mobileView, setMobileView] = useState<'chat' | 'memory'>('chat');

  const [knowledge, setKnowledge] = useState<KnowledgeItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);

  const [addingMode, setAddingMode] = useState<'none' | 'memory' | 'task'>('none');
  const [newCategory, setNewCategory] = useState<ContextCategory>('Санах ой');
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newDueDate, setNewDueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [busyAction, setBusyAction] = useState(false);
  const [sideError, setSideError] = useState<string | null>(null);

  const t = COPY[language];

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = t.pageTitle;
  }, [language, t.pageTitle]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = initAxonSimulation(canvas);
    return () => {
      engine.dispose();
    };
  }, []);

  const loadState = useCallback(async () => {
    try {
      const res = await fetch('/api/agent/state');
      const data = await res.json();
      if (res.ok) {
        if (typeof data.ownerName === 'string') setOwnerName(data.ownerName);
        if (data.language === 'en' || data.language === 'mn') setLanguage(data.language);
        if (Array.isArray(data.knowledge)) setKnowledge(data.knowledge as KnowledgeItem[]);
        if (Array.isArray(data.tasks)) setTasks(data.tasks as TaskItem[]);
      }
    } catch {
      // Initial load failure handled silently
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages, chatLoading]);

  async function handleLanguageChange(nextLang: AppLanguage) {
    if (nextLang === language) return;
    setLanguage(nextLang);
    try {
      await fetch('/api/agent/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: nextLang }),
      });
    } catch {
      // Ignore transient failure
    }
  }

  const unindexedCount = useMemo(
    () => knowledge.filter((k) => !k.indexed).length,
    [knowledge],
  );

  const visibleKnowledge = useMemo(() => {
    if (activeTab === 'Даалгавар') return [];
    if (activeTab === 'Бүгд') return knowledge;
    return knowledge.filter((k) => k.category === activeTab);
  }, [knowledge, activeTab]);

  const showTasks = activeTab === 'Бүгд' || activeTab === 'Даалгавар';

  async function handleSendMessage(promptOverride?: string) {
    const prompt = (promptOverride ?? chatInput).trim();
    if (!prompt || chatLoading) return;

    if (!promptOverride) setChatInput('');
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: prompt },
    ]);
    setChatLoading(true);

    try {
      const res = await fetch('/api/agent/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, message: prompt }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Assistant request failed.');

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: String(data.reply ?? ''),
          toolTrace: Array.isArray(data.toolTrace) ? data.toolTrace : [],
        },
      ]);
      if (Array.isArray(data.knowledge)) setKnowledge(data.knowledge as KnowledgeItem[]);
      if (Array.isArray(data.tasks)) setTasks(data.tasks as TaskItem[]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'error',
          text: err instanceof Error ? err.message : 'Network error.',
        },
      ]);
    } finally {
      setChatLoading(false);
    }
  }

  async function handleResetChat() {
    await fetch('/api/agent/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId }),
    });
    setMessages([]);
  }

  async function handleIndexVectors() {
    setBusyAction(true);
    setSideError(null);
    try {
      const res = await fetch('/api/agent/index', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Vector indexing failed.');
      if (Array.isArray(data.knowledge)) setKnowledge(data.knowledge as KnowledgeItem[]);
    } catch (err) {
      setSideError(err instanceof Error ? err.message : 'Error.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleCreateEntry(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setBusyAction(true);
    setSideError(null);
    try {
      if (addingMode === 'task') {
        const res = await fetch('/api/agent/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: newTitle, dueDate: newDueDate }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to add task.');
        setTasks(data.tasks as TaskItem[]);
      } else {
        const res = await fetch('/api/agent/knowledge', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            category: newCategory,
            title: newTitle,
            content: newContent || newTitle,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to save memory.');
        setKnowledge(data.knowledge as KnowledgeItem[]);
      }
      setNewTitle('');
      setNewContent('');
      setAddingMode('none');
    } catch (err) {
      setSideError(err instanceof Error ? err.message : 'Error.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleToggleTask(id: string) {
    const res = await fetch(`/api/agent/tasks/${id}`, { method: 'PATCH' });
    const data = await res.json();
    if (res.ok && Array.isArray(data.tasks)) {
      setTasks(data.tasks as TaskItem[]);
    }
  }

  async function handleDeleteTask(id: string) {
    const res = await fetch(`/api/agent/tasks/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (res.ok && Array.isArray(data.tasks)) {
      setTasks(data.tasks as TaskItem[]);
    }
  }

  async function handleDeleteKnowledge(id: string) {
    const res = await fetch(`/api/agent/knowledge/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (res.ok && Array.isArray(data.knowledge)) {
      setKnowledge(data.knowledge as KnowledgeItem[]);
    }
  }

  const totalItems = knowledge.length + tasks.length;

  function renderMemorySidebarContent() {
    return (
      <>
        <div className="tags" role="tablist" aria-label={t.sectionMemory}>
          {FILTER_TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={activeTab === tab}
              className={`chip${activeTab === tab ? ' is-active' : ''}`}
              onClick={() => setActiveTab(tab)}
            >
              {TAB_LABELS[language][tab]}
            </button>
          ))}
        </div>

        <div className="left-actions">
          <span className="section-label">{t.sectionMemory}</span>
          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              type="button"
              className="mini-btn"
              onClick={() => setAddingMode(addingMode === 'task' ? 'none' : 'task')}
            >
              {t.addTaskBtn}
            </button>
            <button
              type="button"
              className="mini-btn"
              onClick={() => setAddingMode(addingMode === 'memory' ? 'none' : 'memory')}
            >
              {t.addMemoryBtn}
            </button>
          </div>
        </div>

        {sideError && <div className="inline-error">{sideError}</div>}

        {addingMode !== 'none' && (
          <form className="add-form" onSubmit={handleCreateEntry}>
            {addingMode === 'memory' && (
              <select
                className="field-select"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as ContextCategory)}
              >
                {ENTRY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {TAB_LABELS[language][c]}
                  </option>
                ))}
              </select>
            )}
            <input
              type="text"
              className="field-input"
              placeholder={addingMode === 'task' ? t.taskPlaceholder : t.titlePlaceholder}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              required
            />
            {addingMode === 'task' ? (
              <input
                type="date"
                className="field-input"
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
              />
            ) : (
              <textarea
                rows={2}
                className="field-textarea"
                placeholder={t.contentPlaceholder}
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                required
              />
            )}
            <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="mini-btn"
                onClick={() => setAddingMode('none')}
              >
                {t.cancel}
              </button>
              <button type="submit" disabled={busyAction} className="send-btn">
                {busyAction ? '...' : t.save}
              </button>
            </div>
          </form>
        )}

        <div className="list">
          {showTasks &&
            tasks.map((task) => (
              <div key={task.id} className={`task-row${task.done ? ' is-done' : ''}`}>
                <button
                  type="button"
                  className="task-toggle"
                  onClick={() => handleToggleTask(task.id)}
                >
                  <span className="task-box">{task.done ? '✓' : ''}</span>
                  <span>
                    <div className="task-text">{task.title}</div>
                    <div className="task-due">
                      {task.id} · {task.dueDate}
                    </div>
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="Delete"
                  className="delete-icon-btn"
                  onClick={() => handleDeleteTask(task.id)}
                >
                  ×
                </button>
              </div>
            ))}

          {visibleKnowledge.map((item) => (
            <article key={item.id} className="entry">
              <div className="entry-head">
                <div className="entry-meta">
                  <span className="entry-cat">{TAB_LABELS[language][item.category]}</span>
                  <span> · {item.id} · </span>
                  <span>{item.indexed ? t.indexed : t.pending}</span>
                </div>
                <button
                  type="button"
                  aria-label="Delete"
                  className="delete-icon-btn"
                  onClick={() => handleDeleteKnowledge(item.id)}
                >
                  ×
                </button>
              </div>
              <button
                type="button"
                className="entry-title"
                onClick={() => handleSendMessage(t.explainPrompt(item.title))}
              >
                {item.title}
              </button>
              <div className="entry-body">{item.content}</div>
            </article>
          ))}
        </div>
      </>
    );
  }

  return (
    <>
      <canvas id="bg" ref={canvasRef} />

      <div className="ui">
        <div className="brand">
          <svg
            className="brand-mark"
            width="40"
            height="40"
            viewBox="0 0 40 40"
            aria-hidden="true"
          >
            <circle
              cx="20"
              cy="20"
              r="18.5"
              fill="none"
              stroke="#ffffff"
              strokeWidth="1.6"
            />
            <polygon
              fill="#ffffff"
              points="32,20 23.88,21.61 28.49,28.49 21.61,23.88 20,32 18.39,23.88 11.51,28.49 16.12,21.61 8,20 16.12,18.39 11.51,11.51 18.39,16.12 20,8 21.61,16.12 28.49,11.51 23.88,18.39"
            />
          </svg>
          <div>
            <div className="brand-title">BRADAR AI</div>
            <div className="brand-subtitle">{t.subtitle}</div>
          </div>
        </div>

        <div className="top-right-controls">
          <div className="lang-switch" role="group" aria-label="Language switch">
            <button
              type="button"
              className={`lang-btn${language === 'mn' ? ' is-active' : ''}`}
              onClick={() => handleLanguageChange('mn')}
            >
              MN
            </button>
            <button
              type="button"
              className={`lang-btn${language === 'en' ? ' is-active' : ''}`}
              onClick={() => handleLanguageChange('en')}
            >
              EN
            </button>
          </div>

          {unindexedCount > 0 && (
            <button
              type="button"
              className="index-btn"
              disabled={busyAction}
              onClick={handleIndexVectors}
            >
              {busyAction ? t.indexingBtn : t.indexBtn(unindexedCount)}
            </button>
          )}
          <div className="counter" title={t.totalTitle}>
            {String(totalItems).padStart(2, '0')}
          </div>
        </div>

        <section className="left-panel" aria-label={t.sectionMemory}>
          {renderMemorySidebarContent()}
        </section>

        <main className="assistant-panel" aria-label={t.assistantTitle}>
          <div className="assistant-header">
            <div className="assistant-title">{t.assistantTitle}</div>
            <div className="assistant-header-actions">
              {editingOwner ? (
                <form
                  style={{ display: 'flex', gap: '4px' }}
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const res = await fetch('/api/agent/profile', {
                      method: 'PATCH',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ ownerName: ownerDraft }),
                    });
                    const data = await res.json();
                    if (res.ok && typeof data.ownerName === 'string') {
                      setOwnerName(data.ownerName);
                    }
                    setEditingOwner(false);
                  }}
                >
                  <input
                    type="text"
                    value={ownerDraft}
                    onChange={(e) => setOwnerDraft(e.target.value)}
                    placeholder={t.namePlaceholder}
                    className="field-input"
                    style={{ width: '110px', padding: '3px 6px', fontSize: '11px' }}
                    autoFocus
                  />
                  <button type="submit" className="mini-btn">
                    OK
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => {
                    setOwnerDraft(ownerName === 'Таны' ? '' : ownerName);
                    setEditingOwner(true);
                  }}
                >
                  {t.nameLabel}: {ownerName === 'Таны' ? t.nameSetup : ownerName}
                </button>
              )}
              <button type="button" className="mini-btn" onClick={handleResetChat}>
                {t.newChat}
              </button>
            </div>
          </div>

          <div className="mobile-tabs">
            <button
              type="button"
              className={`mobile-tab${mobileView === 'chat' ? ' is-active' : ''}`}
              onClick={() => setMobileView('chat')}
            >
              {t.mobileChat}
            </button>
            <button
              type="button"
              className={`mobile-tab${mobileView === 'memory' ? ' is-active' : ''}`}
              onClick={() => setMobileView('memory')}
            >
              {t.mobileMemory(totalItems)}
            </button>
          </div>

          {mobileView === 'memory' ? (
            <div className="chat-scroll" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {renderMemorySidebarContent()}
            </div>
          ) : (
            <>
              <div className="chat-scroll" ref={chatScrollRef}>
                {messages.length === 0 ? (
                  <div className="chat-welcome">
                    <div className="chat-welcome-title">{t.welcomeTitle(ownerName)}</div>
                    <p className="chat-welcome-desc">{t.welcomeDesc}</p>
                    <div className="starter-list">
                      {t.starters.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          className="starter-btn"
                          onClick={() => handleSendMessage(prompt)}
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`msg-card${
                        msg.role === 'user' ? ' is-user' : msg.role === 'error' ? ' is-error' : ''
                      }`}
                    >
                      <div className="msg-role">
                        {msg.role === 'user'
                          ? t.youLabel(ownerName)
                          : msg.role === 'error'
                            ? t.errorLabel
                            : 'Bradar AI'}
                      </div>
                      {msg.toolTrace && msg.toolTrace.length > 0 && (
                        <div className="trace-list">
                          {msg.toolTrace.map((step, idx) => (
                            <details key={`${msg.id}-t-${idx}`} className="trace-item">
                              <summary>
                                {step.name}({JSON.stringify(step.args)})
                              </summary>
                              <pre>{step.result}</pre>
                            </details>
                          ))}
                        </div>
                      )}
                      <div className="msg-body">{msg.text}</div>
                    </div>
                  ))
                )}

                {chatLoading && (
                  <div className="msg-card">
                    <div className="msg-role">Bradar AI</div>
                    <div className="msg-body">{t.thinking}</div>
                  </div>
                )}
              </div>

              <form
                className="chat-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSendMessage();
                }}
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder={t.inputPlaceholder}
                  className="field-input"
                  disabled={chatLoading}
                />
                <button
                  type="submit"
                  disabled={chatLoading || !chatInput.trim()}
                  className="send-btn"
                >
                  {t.send}
                </button>
              </form>
            </>
          )}
        </main>
      </div>
    </>
  );
}
