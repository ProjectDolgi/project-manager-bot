#!/usr/bin/env node
'use strict';

/**
 * Проверка интеграции с YooKassa (test-магазин).
 * Не зависит от node_modules: читает .env вручную и использует global fetch (Node 18+).
 *
 * Запуск: node scripts/test-yookassa.js
 */

const fs = require('fs');
const path = require('path');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const rawLine of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadEnvFile(path.join(__dirname, '..', '.env'));

const SHOP_ID = process.env.YOOKASSA_SHOP_ID;
const SECRET_KEY = process.env.YOOKASSA_SECRET_KEY;

const BOT_USERNAME = (process.env.BOT_USERNAME || 'ProjectDolgi_bot')
  .trim()
  .replace(/^@/, '')
  .replace(/^https?:\/\/t\.me\//i, '')
  .replace(/\/+$/, '') || 'ProjectDolgi_bot';

// Повторяем логику бота: после оплаты пользователь должен вернуться в бота,
// даже если в .env указан личный профиль или пустая ссылка https://t.me/.
function normalizeReturnUrl(raw) {
  const botUrl = `https://t.me/${BOT_USERNAME}`;
  const value = (raw || '').trim();
  if (!value) return botUrl;
  if (/^@?[A-Za-z0-9_]+$/.test(value)) return botUrl;
  try {
    const url = new URL(value);
    if (url.hostname === 't.me' || url.hostname === 'telegram.me') return botUrl;
  } catch {
    return botUrl;
  }
  return value;
}

const RETURN_URL = normalizeReturnUrl(process.env.YOOKASSA_RETURN_URL);
const API = process.env.YOOKASSA_API_URL || 'https://api.yookassa.ru/v3';

const results = [];

function check(condition, message) {
  if (condition) {
    results.push({ ok: true, message });
    console.log(`  ✅ ${message}`);
    return true;
  }
  results.push({ ok: false, message });
  console.error(`  ❌ ${message}`);
  return false;
}

function authHeader() {
  return 'Basic ' + Buffer.from(`${SHOP_ID}:${SECRET_KEY}`).toString('base64');
}

async function call(method, endpoint, body, idempotenceKey) {
  const headers = {
    Authorization: authHeader(),
    'Content-Type': 'application/json'
  };
  if (idempotenceKey) headers['Idempotence-Key'] = idempotenceKey;

  const response = await fetch(`${API}${endpoint}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });

  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: response.status, body: json };
}

async function main() {
  console.log('==============================================');
  console.log(' YooKassa integration test');
  console.log('==============================================');
  console.log('API:', API);
  console.log('Shop ID:', SHOP_ID || '(missing)');
  console.log(
    'Secret key:',
    SECRET_KEY ? `${SECRET_KEY.slice(0, 12)}…(${SECRET_KEY.length} chars)` : '(missing)'
  );
  console.log('Return URL:', RETURN_URL);
  console.log('');

  if (!SHOP_ID || !SECRET_KEY) {
    throw new Error('YOOKASSA_SHOP_ID / YOOKASSA_SECRET_KEY не заданы в .env');
  }

  const idempotenceKey = `test_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const paymentPayload = {
    amount: { value: '1.00', currency: 'RUB' },
    capture: true,
    description: 'OpenCode YooKassa integration test',
    confirmation: { type: 'redirect', return_url: RETURN_URL },
    metadata: { source: 'opencode-test-script' }
  };

  console.log('[1] Создание платежа на 1.00 ₽ (POST /payments)');
  console.log('    Idempotence-Key:', idempotenceKey);
  const created = await call('POST', '/payments', paymentPayload, idempotenceKey);
  console.log('    HTTP:', created.status);
  if (created.status !== 200) {
    console.error('    Ответ:', JSON.stringify(created.body, null, 2));
  }

  check(created.status === 200, 'POST /payments вернул HTTP 200');
  const payment = created.body || {};

  check(typeof payment.id === 'string' && payment.id.length > 0, 'ответ содержит id платежа');
  check(payment.status === 'pending', `статус нового платежа = pending (получено: ${payment.status})`);
  check(payment.paid === false, 'paid = false (платёж ещё не оплачен)');
  check(
    Boolean(payment.confirmation && payment.confirmation.confirmation_url),
    'ответ содержит confirmation.confirmation_url'
  );
  check(
    typeof payment.confirmation?.confirmation_url === 'string' &&
      payment.confirmation.confirmation_url.startsWith('https://'),
    'confirmation_url — https-ссылка'
  );
  check(
    payment.amount && payment.amount.value === '1.00' && payment.amount.currency === 'RUB',
    'сумма и валюта совпадают (1.00 RUB)'
  );

  if (payment.id) {
    console.log('');
    console.log('    payment.id        =', payment.id);
    console.log('    payment.status    =', payment.status);
    console.log('    confirmation_url  =', payment.confirmation?.confirmation_url);
  }

  console.log('');
  console.log('[2] Идемпотентность: повторный POST с тем же Idempotence-Key');
  const repeated = await call('POST', '/payments', paymentPayload, idempotenceKey);
  console.log('    HTTP:', repeated.status);
  check(repeated.status === 200, 'повторный POST вернул HTTP 200');
  check(
    repeated.body && repeated.body.id === payment.id,
    'повторный запрос вернул тот же payment.id (идемпотентность работает)'
  );

  console.log('');
  console.log('[3] Получение статуса (GET /payments/{id})');
  const fetched = await call('GET', `/payments/${payment.id}`);
  console.log('    HTTP:', fetched.status);
  check(fetched.status === 200, 'GET /payments/{id} вернул HTTP 200');
  check(fetched.body && fetched.body.id === payment.id, 'GET вернул тот же платёж');
  check(
    fetched.body && (fetched.body.status === 'pending' || fetched.body.status === 'waiting_for_capture'),
    `статус платежа корректен (${fetched.body && fetched.body.status})`
  );

  // Проверка ошибки аутентификации (неверный ключ) — подтверждает, что тестовый ключ реально проверяется API
  console.log('');
  console.log('[4] Проверка защиты API: запрос с неверным секретом');
  const badAuth = await fetch(`${API}/payments/${payment.id}`, {
    method: 'GET',
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${SHOP_ID}:wrong_secret`).toString('base64')
    }
  });
  console.log('    HTTP:', badAuth.status);
  check(badAuth.status === 401 || badAuth.status === 403, 'неверный ключ получает 401/403');

  console.log('');
  console.log('==============================================');
  const failed = results.filter(r => !r.ok);
  if (failed.length > 0) {
    console.error(`РЕЗУЛЬТАТ: ПРОВАЛ (${failed.length} из ${results.length} проверок)`);
    failed.forEach(f => console.error(' -', f.message));
    process.exit(1);
  }
  console.log(`РЕЗУЛЬТАТ: ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (${results.length}/${results.length})`);
  console.log('==============================================');
  console.log('');
  console.log('Ссылка на оплату для ручной проверки:');
  console.log(payment.confirmation?.confirmation_url || '(нет)');
}

main().catch(error => {
  console.error('');
  console.error('РЕЗУЛЬТАТ: ОШИБКА ТЕСТА —', error.message);
  process.exit(1);
});
