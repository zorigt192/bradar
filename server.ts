import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import {
  addKnowledgeItem,
  addTaskItem,
  deleteKnowledgeItem,
  deleteTaskItem,
  getLanguage,
  getOwnerName,
  indexKnowledgeBase,
  listKnowledgeItems,
  listTasks,
  resetSession,
  runAgentTurn,
  setLanguage,
  setOwnerName,
  toggleTaskItem,
  type ContextCategory,
} from './server/agent.ts';

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT ?? 3000);

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/agent/state', (_req, res) => {
    res.json({
      ownerName: getOwnerName(),
      language: getLanguage(),
      knowledge: listKnowledgeItems(),
      tasks: listTasks(),
    });
  });

  app.patch('/api/agent/profile', (req, res) => {
    const body = req.body ?? {};
    const ownerName =
      typeof body.ownerName === 'string' ? setOwnerName(body.ownerName) : getOwnerName();
    const language =
      typeof body.language === 'string' ? setLanguage(body.language) : getLanguage();
    res.json({ ownerName, language });
  });

  app.get('/api/agent/knowledge', (_req, res) => {
    res.json({ items: listKnowledgeItems() });
  });

  app.post('/api/agent/knowledge', async (req, res) => {
    try {
      const title = String(req.body?.title ?? '').trim();
      const content = String(req.body?.content ?? '').trim();
      const category = String(req.body?.category ?? 'Санах ой').trim() as ContextCategory;
      if (!title || !content) {
        res.status(400).json({ error: 'Гарчиг болон агуулга шаардлагатай.' });
        return;
      }
      const created = await addKnowledgeItem(title, content, category);
      res.status(201).json({ item: created, knowledge: listKnowledgeItems() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Мэдлэгийн сан шинэчлэхэд алдаа гарлаа.',
      });
    }
  });

  app.delete('/api/agent/knowledge/:id', (req, res) => {
    const ok = deleteKnowledgeItem(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Бичлэг олдсонгүй.' });
      return;
    }
    res.json({ knowledge: listKnowledgeItems() });
  });

  app.post('/api/agent/tasks', (req, res) => {
    const title = String(req.body?.title ?? '').trim();
    const dueDate = req.body?.dueDate ? String(req.body.dueDate) : undefined;
    if (!title) {
      res.status(400).json({ error: 'Даалгаврын нэр шаардлагатай.' });
      return;
    }
    const created = addTaskItem(title, dueDate);
    res.status(201).json({ task: created, tasks: listTasks() });
  });

  app.patch('/api/agent/tasks/:id', (req, res) => {
    const updated = toggleTaskItem(req.params.id);
    if (!updated) {
      res.status(404).json({ error: 'Даалгавар олдсонгүй.' });
      return;
    }
    res.json({ task: updated, tasks: listTasks() });
  });

  app.delete('/api/agent/tasks/:id', (req, res) => {
    const ok = deleteTaskItem(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Даалгавар олдсонгүй.' });
      return;
    }
    res.json({ tasks: listTasks() });
  });

  app.post('/api/agent/index', async (_req, res) => {
    try {
      await indexKnowledgeBase();
      res.json({ knowledge: listKnowledgeItems() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Вектор индексжүүлэлт амжилтгүй боллоо.',
      });
    }
  });

  app.post('/api/agent/reset', (req, res) => {
    const sessionId = String(req.body?.sessionId ?? 'default').slice(0, 64);
    resetSession(sessionId);
    res.json({ ok: true });
  });

  app.post('/api/agent/chat', async (req, res) => {
    try {
      const message = String(req.body?.message ?? '').trim();
      const sessionId = String(req.body?.sessionId ?? 'default').slice(0, 64);
      if (!message) {
        res.status(400).json({ error: 'Мессеж хоосон байж болохгүй.' });
        return;
      }
      if (message.length > 4000) {
        res.status(400).json({ error: 'Мессеж хэт урт байна (дээд тал нь 4000 тэмдэгт).' });
        return;
      }

      const result = await runAgentTurn(sessionId, message);
      res.json({
        reply: result.reply,
        toolTrace: result.toolTrace,
        knowledge: listKnowledgeItems(),
        tasks: listTasks(),
        model: 'gemini-4-hydrogen',
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Туслах хариулахад алдаа гарлаа.',
      });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`BRADAR AI Personal Assistant server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup failed:', err);
  process.exit(1);
});
