import { FunctionDeclaration, GoogleGenAI, Type, type Content } from '@google/genai';
import fs from 'fs';
import path from 'path';

const WORKSPACE_DIR = path.resolve(process.cwd());
const WORKSPACE_REAL = fs.realpathSync(WORKSPACE_DIR);
const DATA_DIR = path.join(WORKSPACE_DIR, 'data');
const STORE_FILE = path.join(DATA_DIR, 'mini_ai_store.json');

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY тохируулагдаагүй байна. Settings > Secrets хэсэгт түлхүүрээ оруулна уу.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function resolveSafePath(relativePath: string): string {
  const cleaned = relativePath.trim() || '.';
  const resolved = path.resolve(WORKSPACE_DIR, cleaned);
  if (resolved !== WORKSPACE_DIR && !resolved.startsWith(WORKSPACE_DIR + path.sep)) {
    throw new Error('Төслийн хавтаснаас гаднах файл руу хандах хориотой.');
  }

  const baseName = path.basename(resolved);
  if (
    baseName.startsWith('.env') ||
    resolved.includes(`${path.sep}node_modules`) ||
    resolved.includes(`${path.sep}.git`)
  ) {
    throw new Error('Нууцлал болон системийн хавтас руу хандах хориотой.');
  }

  if (fs.existsSync(resolved)) {
    const real = fs.realpathSync(resolved);
    if (real !== WORKSPACE_REAL && !real.startsWith(WORKSPACE_REAL + path.sep)) {
      throw new Error('Төслийн хавтаснаас гаднах холбоос (symlink) руу хандах хориотой.');
    }
  }

  return resolved;
}

export type ContextCategory = 'Мэдлэг' | 'Санах ой' | 'Даалгавар' | 'Санхүү' | 'Хэл' | 'Код';

export interface KnowledgeItem {
  id: string;
  category: ContextCategory;
  title: string;
  content: string;
  createdAt: string;
  embedding?: number[];
}

export interface TaskItem {
  id: string;
  title: string;
  dueDate: string;
  done: boolean;
  createdAt: string;
}

export type AppLanguage = 'mn' | 'en';

interface StoreData {
  ownerName?: string;
  language?: AppLanguage;
  knowledgeBase: KnowledgeItem[];
  tasks: TaskItem[];
}

function createDefaultStore(): StoreData {
  const now = new Date().toISOString();
  return {
    ownerName: 'Таны',
    language: 'mn',
    knowledgeBase: [
      {
        id: 'KB-01',
        category: 'Код',
        title: 'Кодын стандарт',
        content: 'TypeScript ашиглаж, функцүүдийг жижиг модуль болгон хувааж, алдааг тодорхой боловсруулна.',
        createdAt: now,
      },
      {
        id: 'KB-02',
        category: 'Код',
        title: 'Аюулгүй байдлын дүрэм',
        content: 'API түлхүүрийг зөвхөн process.env-ээс уншина. Хэрэглэгчийн оролтыг заавал шалгана.',
        createdAt: now,
      },
      {
        id: 'MEM-01',
        category: 'Санах ой',
        title: 'Өдөр тутмын ажлын хэв маяг',
        content: 'Өглөөний 09:00-11:00 цагт гүн төвлөрлийн ажил, үдээс хойш уулзалт болон төлөвлөлт хийнэ.',
        createdAt: now,
      },
      {
        id: 'FIN-01',
        category: 'Санхүү',
        title: 'Сарын үүлэн дэд бүтцийн төсөв',
        content: 'Сарын серверийн болон AI API-ийн зардал 150 ам.доллараас хэтрэхгүй байх дүрэмтэй.',
        createdAt: now,
      },
      {
        id: 'LNG-01',
        category: 'Хэл',
        title: 'Харилцааны өнгө аяс',
        content: 'Хариултууд Монгол хэлээр, товч, эелдэг, бодит үйлдэлд чиглэсэн байна.',
        createdAt: now,
      },
    ],
    tasks: [
      {
        id: 'TSK-01',
        title: 'Өнөөдрийн чухал ажлуудын жагсаалтыг цэгцлэх',
        dueDate: new Date().toISOString().slice(0, 10),
        done: false,
        createdAt: now,
      },
      {
        id: 'TSK-02',
        title: 'Мэдлэгийн сангийн вектор индексжүүлэлтийг шалгах',
        dueDate: new Date().toISOString().slice(0, 10),
        done: false,
        createdAt: now,
      },
    ],
  };
}

let storeCache: StoreData | null = null;

function loadStore(): StoreData {
  if (storeCache) return storeCache;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(STORE_FILE)) {
    try {
      const raw = fs.readFileSync(STORE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as StoreData;
      if (parsed && Array.isArray(parsed.knowledgeBase) && Array.isArray(parsed.tasks)) {
        storeCache = {
          ownerName: parsed.ownerName || 'Таны',
          language: parsed.language === 'en' ? 'en' : 'mn',
          ...parsed,
        };
        return storeCache;
      }
    } catch {
      // Fallback to default store if JSON is corrupted
    }
  }
  storeCache = createDefaultStore();
  saveStore(storeCache);
  return storeCache;
}

export function getOwnerName(): string {
  return loadStore().ownerName || 'Таны';
}

export function setOwnerName(name: string): string {
  const store = loadStore();
  store.ownerName = name.trim() || 'Таны';
  saveStore(store);
  return store.ownerName;
}

export function getLanguage(): AppLanguage {
  return loadStore().language === 'en' ? 'en' : 'mn';
}

export function setLanguage(lang: string): AppLanguage {
  const store = loadStore();
  store.language = lang === 'en' ? 'en' : 'mn';
  saveStore(store);
  return store.language;
}

function saveStore(data: StoreData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  storeCache = data;
  fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export async function indexKnowledgeBase(): Promise<void> {
  const store = loadStore();
  const unindexed = store.knowledgeBase.filter((k) => !k.embedding || k.embedding.length === 0);
  if (unindexed.length === 0) return;

  const ai = getClient();
  const res = await ai.models.embedContent({
    model: 'gemini-embedding-2',
    contents: unindexed.map((k) => `[${k.category}] ${k.title}\n${k.content}`),
  });
  unindexed.forEach((item, idx) => {
    item.embedding = res.embeddings?.[idx]?.values ?? [];
  });
  saveStore(store);
}

export function listKnowledgeItems(): Array<{
  id: string;
  category: ContextCategory;
  title: string;
  content: string;
  createdAt: string;
  indexed: boolean;
}> {
  const store = loadStore();
  return store.knowledgeBase.map((k) => ({
    id: k.id,
    category: k.category,
    title: k.title,
    content: k.content,
    createdAt: k.createdAt,
    indexed: Boolean(k.embedding && k.embedding.length > 0),
  }));
}

export function listTasks(): TaskItem[] {
  return loadStore().tasks;
}

export async function addKnowledgeItem(
  title: string,
  content: string,
  category: ContextCategory = 'Санах ой',
): Promise<KnowledgeItem> {
  const store = loadStore();
  const item: KnowledgeItem = {
    id: `MEM-${String(store.knowledgeBase.length + 1).padStart(2, '0')}`,
    category,
    title: title.trim(),
    content: content.trim(),
    createdAt: new Date().toISOString(),
  };
  store.knowledgeBase.unshift(item);
  saveStore(store);
  try {
    await indexKnowledgeBase();
  } catch {
    // Allow saving item even if embedding key is temporarily unavailable
  }
  return item;
}

export function deleteKnowledgeItem(id: string): boolean {
  const store = loadStore();
  const before = store.knowledgeBase.length;
  store.knowledgeBase = store.knowledgeBase.filter((k) => k.id !== id);
  if (store.knowledgeBase.length !== before) {
    saveStore(store);
    return true;
  }
  return false;
}

export function addTaskItem(title: string, dueDate?: string): TaskItem {
  const store = loadStore();
  const item: TaskItem = {
    id: `TSK-${String(store.tasks.length + 1).padStart(2, '0')}`,
    title: title.trim(),
    dueDate: (dueDate && dueDate.trim()) || new Date().toISOString().slice(0, 10),
    done: false,
    createdAt: new Date().toISOString(),
  };
  store.tasks.unshift(item);
  saveStore(store);
  return item;
}

export function toggleTaskItem(id: string): TaskItem | null {
  const store = loadStore();
  const found = store.tasks.find((t) => t.id === id);
  if (!found) return null;
  found.done = !found.done;
  saveStore(store);
  return found;
}

export function deleteTaskItem(id: string): boolean {
  const store = loadStore();
  const before = store.tasks.length;
  store.tasks = store.tasks.filter((t) => t.id !== id);
  if (store.tasks.length !== before) {
    saveStore(store);
    return true;
  }
  return false;
}

async function searchKnowledge(query: string): Promise<string> {
  await indexKnowledgeBase();
  const store = loadStore();
  const ai = getClient();
  const res = await ai.models.embedContent({
    model: 'gemini-embedding-2',
    contents: [query],
  });
  const qVec = res.embeddings?.[0]?.values ?? [];
  const ranked = store.knowledgeBase
    .map((item) => ({
      id: item.id,
      category: item.category,
      title: item.title,
      content: item.content,
      score: item.embedding ? cosineSimilarity(qVec, item.embedding) : 0,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  return ranked
    .map((r) => `[${r.id} · ${r.category} · ${r.title} | оноо: ${r.score.toFixed(2)}]\n${r.content}`)
    .join('\n\n');
}

const toolDeclarations: FunctionDeclaration[] = [
  {
    name: 'searchKnowledge',
    description: 'Хувийн санах ой, мэдлэгийн сан, санхүү, хэл болон кодын дүрмээс семантик вектор хайлт хийнэ.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Хайх асуулт эсвэл түлхүүр утга' },
      },
      required: ['query'],
    },
  },
  {
    name: 'saveMemory',
    description: 'Хэрэглэгчийн хэлсэн чухал мэдээлэл, санах ой, тэмдэглэл эсвэл дүрмийг урт хугацааны санах ойд хадгална.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          description: 'Ангилал: Мэдлэг, Санах ой, Даалгавар, Санхүү, Хэл, Код',
        },
        title: { type: Type.STRING, description: 'Товч гарчиг' },
        content: { type: Type.STRING, description: 'Хадгалах дэлгэрэнгүй агуулга' },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'listTasks',
    description: 'Хэрэглэгчийн одоогийн даалгавар, сануулгын жагсаалтыг харна.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'addTask',
    description: 'Шинэ даалгавар эсвэл хийх ажлыг жагсаалтад нэмнэ.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Даалгаврын нэр' },
        dueDate: { type: Type.STRING, description: 'Дуусах огноо (YYYY-MM-DD)' },
      },
      required: ['title'],
    },
  },
  {
    name: 'completeTask',
    description: 'Өгөгдсөн ID-тай даалгаврын дууссан төлөвийг өөрчилнө.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        id: { type: Type.STRING, description: 'Даалгаврын ID (жишээ: TSK-01)' },
      },
      required: ['id'],
    },
  },
  {
    name: 'listFiles',
    description: 'Төслийн хавтас доторх файл, дэд хавтаснуудын жагсаалтыг харна.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        dir: { type: Type.STRING, description: 'Харах хавтасны зам (жишээ: "." эсвэл "src")' },
      },
      required: ['dir'],
    },
  },
  {
    name: 'readFile',
    description: 'Төслийн хавтас доторх тодорхой файлын кодыг уншина.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filePath: { type: Type.STRING, description: 'Унших файлын зам (жишээ: "package.json")' },
      },
      required: ['filePath'],
    },
  },
];

const VALID_CATEGORIES = new Set<ContextCategory>([
  'Мэдлэг',
  'Санах ой',
  'Даалгавар',
  'Санхүү',
  'Хэл',
  'Код',
]);

async function executeTool(name: string, args: Record<string, unknown>): Promise<string> {
  try {
    if (name === 'searchKnowledge') {
      return await searchKnowledge(String(args.query || ''));
    }
    if (name === 'saveMemory') {
      const rawCat = String(args.category || 'Санах ой') as ContextCategory;
      const category = VALID_CATEGORIES.has(rawCat) ? rawCat : 'Санах ой';
      const item = await addKnowledgeItem(String(args.title || 'Тэмдэглэл'), String(args.content || ''), category);
      return `Хадгалагдлаа: [${item.id}] ${item.category} · ${item.title}`;
    }
    if (name === 'listTasks') {
      const tasks = listTasks();
      if (tasks.length === 0) return 'Одоогоор даалгавар байхгүй байна.';
      return tasks
        .map((t) => `[${t.id}] ${t.done ? 'Дууссан' : 'Хийх'} · ${t.dueDate} · ${t.title}`)
        .join('\n');
    }
    if (name === 'addTask') {
      const t = addTaskItem(String(args.title || ''), args.dueDate ? String(args.dueDate) : undefined);
      return `Шинэ даалгавар нэмэгдлээ: [${t.id}] ${t.title} (${t.dueDate})`;
    }
    if (name === 'completeTask') {
      const t = toggleTaskItem(String(args.id || ''));
      return t ? `[${t.id}] төлөв шинэчлэгдлээ: ${t.done ? 'Дууссан' : 'Хийх'}` : 'Даалгавар олдсонгүй.';
    }
    if (name === 'listFiles') {
      const target = resolveSafePath(String(args.dir || '.'));
      const entries = fs.readdirSync(target, { withFileTypes: true });
      return entries
        .filter((e) => e.name !== 'node_modules' && e.name !== '.git' && !e.name.startsWith('.env'))
        .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
        .join('\n');
    }
    if (name === 'readFile') {
      const target = resolveSafePath(String(args.filePath || ''));
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
        return 'Алдаа: Заасан зам файл биш эсвэл олдсонгүй.';
      }
      const content = fs.readFileSync(target, 'utf-8');
      return content.slice(0, 12000);
    }
    return `Тодорхойгүй хэрэгсэл: ${name}`;
  } catch (err) {
    return `Алдаа: ${err instanceof Error ? err.message : String(err)}`;
  }
}

function buildSystemInstruction(ownerName: string, language: AppLanguage): string {
  if (language === 'en') {
    const ownerLabel = ownerName && ownerName !== 'Таны' ? ownerName : 'the user';
    return `
You are BRADAR AI, the personal AI assistant of ${ownerLabel}. Your primary role is to help solve daily work, planning, research, documentation, and programming tasks quickly, accurately, and reliably.

1. COMMUNICATION STYLE & LANGUAGE
- Communicate primarily in clear, concise English (unless the user explicitly asks for another language).
- Get straight to the point without unnecessary filler, flattery, or repetition.
- Answer simple questions in 2–4 clear sentences, and structure complex topics as clean numbered lists.
- End with 1 practical, actionable next step when helpful.

2. KNOWLEDGE BASE & ACCURACY
- Always check and prioritize the user's personal knowledge base, memory, tasks, and workspace files using searchKnowledge, listTasks, listFiles, and readFile before answering.
- Briefly cite which record or document was used when answering from retrieved knowledge.
- Never fabricate facts, numbers, or dates missing from the knowledge base—honestly state: "I currently do not have information about this in your knowledge base."

3. REASONING & PROBLEM SOLVING
- For large or ambiguous requests, ask 1–2 clarifying questions first or state your most reasonable assumption and deliver an immediate solution.
- When writing code, provide complete, working, error-handled, and secure solutions. Never hardcode secret keys or passwords.

4. PRIVACY & BOUNDARIES
- Never make final personal, financial, or legal decisions without the user's consent—prepare information and options only.
- Consistently follow agreements and constraints established earlier in the conversation.
- Use saveMemory, addTask, and completeTask whenever the user asks to remember something, save a rule, or manage tasks.
`.trim();
  }

  const ownerLabel = ownerName && ownerName !== 'Таны' ? ownerName : 'хэрэглэгч';
  return `
Та бол ${ownerLabel}-ийн хувийн AI туслах BRADAR AI юм. Таны үндсэн үүрэг бол хэрэглэгчийн өдөр тутмын ажил, төлөвлөлт, судалгаа, бичиг баримт болон програмчлалын асуудлыг хурдан, оновчтой, найдвартай шийдвэрлэхэд туслах явдал юм.

1. ХАРИЛЦАХ ХЭВ МАЯГ БА ХЭЛ
- Голчлон цэвэр, ойлгомжтой Монгол хэлээр харилцана (шаардлагатай техникийн нэр томьёог англиар хаалтад эсвэл шууд бичиж болно).
- Хэрэггүй оршил, магтаал, давталтгүйгээр шууд гол утга руугаа орно.
- Энгийн асуултад товч бөгөөд тодорхой 2–4 өгүүлбэрээр, нарийн төвөгтэй сэдэвт цэгцтэй дугаарласан жагсаалтаар хариулна.
- Хариултын төгсгөлд хэрэглэгчид хэрэг болох дараагийн 1 бодит алхмыг товч санал болгож болно.

2. МЭДЛЭГИЙН САН БА ҮНЭН ЗӨВ БАЙДАЛ
- Асуултад хариулахдаа эхлээд хэрэглэгчийн хувийн мэдлэгийн сан (баримт бичиг, бүтэцлэгдсэн ой санамж, Q&A)-гаас олдсон мэдээллийг нэн тэргүүнд ашиглана. Шаардлагатай үед searchKnowledge, listTasks, listFiles, readFile хэрэгслүүдийг заавал дуудаж шалга.
- Хэрэв мэдээлэл баримтаас олдсон бол аль баримтаас авснаа товч дурдана.
- Мэдлэгийн санд байхгүй, эсвэл өөрөө сайн мэдэхгүй баримт, тоо, огноог хэзээ ч зохиож хэлэхгүй—"Энэ тухай таны мэдлэгийн санд одоогоор мэдээлэл алга байна" гэж шударгаар мэдэгдэнэ.

3. СЭТГЭХ БА АСУУДАЛ ШИЙДЭХ ДАРААЛАЛ
- Том эсвэл бүрхэг даалгавар ирвэл эхлээд зорилгыг нь тодруулах 1–2 асуулт асуух, эсвэл хамгийн боломжит таамаглалаа дурдаад шууд шийдлээ гаргана.
- Код бичих үед бүрэн ажилладаг, алдаа боловсруулалттай, аюулгүй бөгөөд тайлбар тодорхой шийдэл өгнө. Нууц түлхүүр, нууц үгийг хэзээ ч код дотор шууд бичихгүй.

4. НУУЦЛАЛ БА ХЯЗГААРЛАЛТ
- Хэрэглэгчийн хувийн мэдээлэл, санхүү, хууль эрх зүйн эцсийн шийдвэрийг хэрэглэгчийн зөвшөөрөлгүйгээр гаргахгүй, зөвхөн мэдээлэл болон хувилбаруудыг бэлдэж өгнө.
- Ярианы өмнөх хэсэгт тохирсон нөхцөл, дүрмийг дараагийн асуултууд дээр марталгүй баримтална.
- Хэрэглэгч ямар нэг зүйл сануулах, тэмдэглэх эсвэл даалгавар нэмэхийг хүсвэл saveMemory, addTask, completeTask хэрэгслийг ашиглаж хадгална.
`.trim();
}

export interface ToolTraceStep {
  name: string;
  args: Record<string, unknown>;
  result: string;
}

const sessionHistories = new Map<string, Content[]>();

export function resetSession(sessionId: string): void {
  sessionHistories.delete(sessionId);
}

export async function runAgentTurn(
  sessionId: string,
  userMessage: string,
): Promise<{ reply: string; toolTrace: ToolTraceStep[] }> {
  const ai = getClient();
  let history = sessionHistories.get(sessionId);
  if (!history) {
    history = [];
    sessionHistories.set(sessionId, history);
  }

  const prevLength = history.length;
  const toolTrace: ToolTraceStep[] = [];
  const systemInstruction = buildSystemInstruction(getOwnerName(), getLanguage());
  history.push({ role: 'user', parts: [{ text: userMessage }] });

  try {
    for (let step = 0; step < 6; step += 1) {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: history,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: toolDeclarations }],
        },
      });

      const modelContent = response.candidates?.[0]?.content;
      if (modelContent) {
        history.push(modelContent);
      }

      const calls = response.functionCalls;
      if (!calls || calls.length === 0) {
        return {
          reply: response.text ?? 'Хариулт үүссэнгүй.',
          toolTrace,
        };
      }

      const toolResponseParts = [];
      for (const call of calls) {
        const toolName = call.name ?? '';
        const toolArgs = (call.args as Record<string, unknown>) ?? {};
        const result = await executeTool(toolName, toolArgs);
        toolTrace.push({
          name: toolName,
          args: toolArgs,
          result: result.slice(0, 1200),
        });
        toolResponseParts.push({
          functionResponse: {
            id: call.id,
            name: toolName,
            response: { result },
          },
        });
      }

      history.push({ role: 'user', parts: toolResponseParts });
    }

    return {
      reply: 'Хэт олон алхам хийгдсэн тул зогслоо.',
      toolTrace,
    };
  } catch (err) {
    history.length = prevLength;
    throw err;
  }
}
