/**
 * Тест AI-помощника через локальный OpenAI-совместимый mock-сервер.
 * Проверяет, что бот использует OPENAI_BASE_URL (в т.ч. OpenRouter-подобный)
 * и корректно обрабатывает ответы и ошибки провайдера.
 *
 * Запуск: node scripts/test-ai.js
 */

const http = require('http');
const path = require('path');

const repo = path.resolve(__dirname, '..');

// Эти значения должны быть выставлены ДО загрузки config.
process.env.BOT_USERNAME = 'ProjectDolgi_bot';
process.env.YOOKASSA_RETURN_URL = 'https://t.me/Tryagaindeer';
process.env.OPENAI_API_KEY = 'test-key';
process.env.OPENAI_MODEL = 'openai/gpt-4o-mini';

let passed = 0;
let failed = 0;

function check(condition, label) {
  if (condition) {
    passed += 1;
    console.log(`  ✅ ${label}`);
  } else {
    failed += 1;
    console.error(`  ❌ ${label}`);
  }
}

let lastRequest = null;
let failMode = false;

const server = http.createServer((req, res) => {
  let raw = '';

  req.on('data', (chunk) => {
    raw += chunk;
  });

  req.on('end', () => {
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'not found' } }));
      return;
    }

    let body = {};
    try {
      body = JSON.parse(raw || '{}');
    } catch {
      body = {};
    }

    lastRequest = { headers: req.headers, body };

    if (failMode) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          error: { message: 'invalid api key', type: 'invalid_request_error' }
        })
      );
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        id: 'chatcmpl-test',
        object: 'chat.completion',
        created: Math.floor(Date.now() / 1000),
        model: body.model,
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: 'Тестовый ответ AI' },
            finish_reason: 'stop'
          }
        ],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
      })
    );
  });
});

(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  process.env.OPENAI_BASE_URL = `http://127.0.0.1:${port}/v1`;

  const {
    config,
    BOT_USERNAME,
    resolveYooKassaReturnUrl
  } = require(path.join(repo, 'dist', 'config', 'config.js'));
  const { AIService } = require(path.join(repo, 'dist', 'services', 'ai.service.js'));

  const botUrl = 'https://t.me/ProjectDolgi_bot';

  console.log('\n[1] Возврат после оплаты ведёт на бота');
  check(BOT_USERNAME === 'ProjectDolgi_bot', 'BOT_USERNAME = ProjectDolgi_bot');
  check(
    config.YOOKASSA_RETURN_URL === botUrl,
    'личный профиль Tryagaindeer заменён на ссылку бота'
  );
  check(
    resolveYooKassaReturnUrl('https://t.me/', 'ProjectDolgi_bot') === botUrl,
    'пустая ссылка https://t.me/ заменяется на бота'
  );
  check(
    resolveYooKassaReturnUrl('https://t.me/ProjectDolgi_bot', 'ProjectDolgi_bot') === botUrl,
    'правильная ссылка на бота сохраняется'
  );
  check(
    resolveYooKassaReturnUrl('@Tryagaindeer', 'ProjectDolgi_bot') === botUrl,
    '@username личного профиля заменяется на бота'
  );
  check(
    resolveYooKassaReturnUrl('https://example.com/return', 'ProjectDolgi_bot') ===
      'https://example.com/return',
    'ссылка на сторонний сайт не меняется'
  );

  console.log('\n[2] AI использует OPENAI_BASE_URL и OPENAI_MODEL');
  check(config.OPENAI_BASE_URL === `http://127.0.0.1:${port}/v1`, 'config подхватил base URL');
  check(config.OPENAI_MODEL === 'openai/gpt-4o-mini', 'config подхватил модель');

  const ai = new AIService();
  const fakeProjectService = {
    getAllUsers: async () => [
      { name: 'Admin', username: 'admin', role: 'admin' }
    ],
    getActiveProjects: async () => [{ name: 'Тестовый проект', description: 'Описание' }],
    getTodayStatuses: async () => []
  };

  const answer = await ai.processQuestionWithContext('Привет, AI', fakeProjectService);
  check(answer === 'Тестовый ответ AI', 'AI вернул ответ провайдера');
  check(Boolean(lastRequest), 'запрос дошёл до mock-провайдера');
  check(
    lastRequest.headers.authorization === 'Bearer test-key',
    'ключ передан в заголовке Authorization'
  );
  check(
    lastRequest.body.model === 'openai/gpt-4o-mini',
    'модель передана в запросе'
  );
  check(
    Array.isArray(lastRequest.body.messages) &&
      lastRequest.body.messages.some(
        (message) => message.role === 'user' && message.content === 'Привет, AI'
      ),
    'вопрос пользователя передан в запросе'
  );

  console.log('\n[3] Понятная ошибка при неверном ключе');
  failMode = true;
  const failedAnswer = await ai.processQuestionWithContext('Ещё вопрос', fakeProjectService);
  check(
    failedAnswer.includes('401/403') && failedAnswer.includes('OPENAI_API_KEY'),
    'сообщение подсказывает проверить OPENAI_API_KEY'
  );

  server.close();

  console.log(`\nРезультат: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exitCode = 1;
  }
})().catch((error) => {
  console.error('\nFAIL:', error);
  server.close();
  process.exitCode = 1;
});
