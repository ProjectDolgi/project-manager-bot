#!/usr/bin/env node
'use strict';

/**
 * Полный интеграционный тест оплаты БЕЗ реального YooKassa.
 * Поднимает локальный mock-сервер YooKassa API и прогоняет реальный
 * скомпилированный PaymentService + DatabaseService + SubscriptionService.
 *
 * Запуск (после npm run build): node scripts/test-payment-flow.js
 */

const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');
const assert = require('assert');
const { randomUUID } = require('crypto');

const MOCK_SECRET = 'test_mock_secret_key_for_local_tests';

// ---- Mock YooKassa -------------------------------------------------------
const payments = new Map(); // id -> payment
const byIdempotenceKey = new Map(); // key -> id
let lastCreateBody = null;

function createMockServer() {
  const server = http.createServer((req, res) => {
    const send = (status, obj) => {
      const body = JSON.stringify(obj);
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(body);
    };

    // Basic auth check
    const auth = req.headers['authorization'] || '';
    const expected =
      'Basic ' + Buffer.from(`1550021:${MOCK_SECRET}`).toString('base64');
    if (auth !== expected) {
      return send(401, { type: 'error', code: 'invalid_credentials', description: 'bad auth' });
    }

    const url = new URL(req.url, 'http://localhost');

    // GET /v3/payments/:id
    if (req.method === 'GET' && url.pathname.startsWith('/v3/payments/')) {
      const id = url.pathname.split('/').pop();
      const payment = payments.get(id);
      if (!payment) {
        return send(404, { type: 'error', code: 'not_found', description: 'not found' });
      }
      return send(200, payment);
    }

    // POST /v3/payments
    if (req.method === 'POST' && url.pathname === '/v3/payments') {
      let raw = '';
      req.on('data', chunk => {
        raw += chunk;
      });
      req.on('end', () => {
        const idempotenceKey = req.headers['idempotence-key'];
        if (!idempotenceKey) {
          return send(400, {
            type: 'error',
            code: 'invalid_request',
            description: 'Idempotence-Key header is required'
          });
        }

        // идемпотентность
        if (byIdempotenceKey.has(idempotenceKey)) {
          return send(200, payments.get(byIdempotenceKey.get(idempotenceKey)));
        }

        let body;
        try {
          body = JSON.parse(raw);
        } catch {
          return send(400, {
            type: 'error',
            code: 'invalid_request',
            description: 'invalid json'
          });
        }

        if (!body.amount || typeof body.amount.value !== 'string' || body.amount.currency !== 'RUB') {
          return send(400, {
            type: 'error',
            code: 'invalid_request',
            description: 'invalid amount'
          });
        }
        if (!body.confirmation || body.confirmation.type !== 'redirect') {
          return send(400, {
            type: 'error',
            code: 'invalid_request',
            description: 'confirmation is required'
          });
        }

        // Магазин без recurring-платежей: сохранение карты запрещено
        if (body.save_payment_method === true) {
          return send(403, {
            type: 'error',
            code: 'forbidden',
            description: "This store can't make recurring payments. Contact the YooMoney manager to learn more"
          });
        }

        lastCreateBody = body;

        const id = randomUUID();
        payments.set(id, {
          id,
          status: 'pending',
          paid: false,
          amount: body.amount,
          description: body.description,
          metadata: body.metadata,
          _saved: body.save_payment_method === true,
          confirmation: {
            type: 'redirect',
            confirmation_url: `https://yoomoney.ru/checkout/payments/v2/contract?orderId=${id}`
          },
          created_at: new Date().toISOString()
        });
        byIdempotenceKey.set(idempotenceKey, id);
        return send(200, payments.get(id));
      });
      return;
    }

    send(404, { type: 'error', code: 'not_found', description: 'unknown route' });
  });

  return server;
}

function markPaid(id) {
  const payment = payments.get(id);
  if (!payment) throw new Error('unknown payment ' + id);
  payment.status = 'succeeded';
  payment.paid = true;
  payment.payment_method = {
    id: 'pm_mock_123',
    saved: Boolean(payment._saved),
    type: 'bank_card',
    title: 'Mock card'
  };
}

function markCanceled(id) {
  const payment = payments.get(id);
  payment.status = 'canceled';
  payment.paid = false;
  payment.cancellation_details = { party: 'yoo_money', reason: 'payment_canceled' };
}

// ---- Test runner ---------------------------------------------------------
const checks = [];
function check(cond, message) {
  if (cond) {
    checks.push({ ok: true, message });
    console.log(`  ✅ ${message}`);
  } else {
    checks.push({ ok: false, message });
    console.error(`  ❌ ${message}`);
  }
}

async function main() {
  const server = createMockServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  console.log('Mock YooKassa слушает порт', port);

  // ENV должен быть выставлен ДО require скомпилированных модулей
  const tmpDb = path.join(os.tmpdir(), `opencode-payments-test-${Date.now()}.db`);
  process.env.YOOKASSA_SHOP_ID = '1550021';
  process.env.YOOKASSA_SECRET_KEY = MOCK_SECRET;
  process.env.YOOKASSA_API_URL = `http://127.0.0.1:${port}/v3`;
  process.env.YOOKASSA_RETURN_URL = 'https://t.me/test_bot';
  process.env.YOOKASSA_SEND_RECEIPT = 'false';
  process.env.DATABASE_PATH = tmpDb;
  process.env.MONTHLY_PRICE = '390';
  process.env.YEARLY_PRICE = '3500';

  const { DatabaseService } = require('../dist/services/database.service.js');
  const { SubscriptionService } = require('../dist/services/subscription.service.js');
  const { PaymentService } = require('../dist/services/payment.service.js');

  const db = new DatabaseService();
  await db.connect();
  const subscriptionService = new SubscriptionService(db);
  const paymentService = new PaymentService(db, subscriptionService);

  const telegramId = '777000111';
  const user = await db.createUser(telegramId, 'Test User');
  await subscriptionService.ensureTrialSubscription(user.id);

  check(paymentService.isYooKassaEnabled(), 'YooKassa включена (config подхватил тестовый API URL)');

  // ---- Сценарий 1: пользователь нажимает "Месячная подписка" ----
  console.log('\n[1] startSubscriptionPayment (месячная подписка)');
  const replies = [];
  const ctx = {
    from: { id: parseInt(telegramId, 10) },
    reply: async (text, extra) => {
      replies.push({ text, extra });
    }
  };

  const monthly = paymentService.getPlans().find(p => p.id === 'monthly');
  await paymentService.startSubscriptionPayment(ctx, monthly);

  check(replies.length === 1, 'бот отправил одно сообщение со счётом');
  const reply = replies[0];
  check(/Перейти к оплате/.test(reply.text), 'сообщение содержит кнопку «Перейти к оплате»');
  check(typeof reply.extra === 'object' && reply.extra !== null, 'сообщение содержит inline-клавиатуру');

  const buttons = JSON.stringify(reply.extra || {});
  check(buttons.includes('check_payment:'), 'есть кнопка check_payment:<paymentId>');
  check(buttons.includes('https://yoomoney.ru/'), 'есть HTTPS-ссылка на оплату');
  check(
    lastCreateBody && lastCreateBody.save_payment_method !== true,
    'не запрашивает сохранение карты (recurring) — иначе магазин вернёт 403'
  );
  check(
    lastCreateBody &&
      lastCreateBody.confirmation &&
      lastCreateBody.confirmation.return_url === 'https://t.me/ProjectDolgi_bot',
    'return_url после оплаты ведёт в бота @ProjectDolgi_bot'
  );

  const pending = await db.getPendingPayments();
  check(pending.length === 1, 'в БД создан ровно один pending-платёж');
  const record = pending[0];
  check(record.plan === 'monthly', 'тариф сохранён: monthly');
  check(record.amount === 39000, 'сумма сохранена в копейках: 39000');

  // ---- Сценарий 2: оплата ещё не поступила ----
  console.log('\n[2] checkPaymentAndActivate до оплаты');
  const notPaid = await paymentService.checkPaymentAndActivate(record.payment_id);
  check(notPaid.found && !notPaid.activated, 'подписка НЕ активирована до оплаты');
  check(notPaid.status === 'pending', 'статус платежа pending');

  // ---- Сценарий 3: пользователь оплатил ----
  console.log('\n[3] checkPaymentAndActivate после оплаты');
  markPaid(record.payment_id);
  const paid = await paymentService.checkPaymentAndActivate(record.payment_id);
  check(paid.activated && !paid.alreadyProcessed, 'подписка активирована после оплаты');

  const sub = await db.getSubscriptionByUserId(user.id);
  check(sub.status === 'active', 'subscription.status = active');
  check(sub.plan === 'monthly', 'subscription.plan = monthly');
  check(sub.auto_renew === 0, 'автопродление отключено (карта не сохраняется)');
  const endBeforeRepeat = sub.end_date;

  // ---- Сценарий 4: повторная проверка не продлевает второй раз ----
  console.log('\n[4] Идемпотентность повторной проверки');
  const repeat = await paymentService.checkPaymentAndActivate(record.payment_id);
  check(repeat.activated && repeat.alreadyProcessed, 'повторная проверка сообщает "уже учтено"');
  const sub2 = await db.getSubscriptionByUserId(user.id);
  check(sub2.end_date === endBeforeRepeat, 'повторная проверка НЕ продлила подписку ещё раз');

  // ---- Сценарий 5: cron забирает оплату без нажатия кнопки ----
  console.log('\n[5] processPendingPayments (cron)');
  const replies2 = [];
  const ctx2 = {
    from: { id: parseInt(telegramId, 10) },
    reply: async (text, extra) => replies2.push({ text, extra })
  };
  const yearly = paymentService.getPlans().find(p => p.id === 'yearly');
  await paymentService.startSubscriptionPayment(ctx2, yearly);

  const pending2 = await db.getPendingPayments();
  check(pending2.length === 1, 'создан новый pending-платёж (годовой)');
  const yearlyRecord = pending2[0];
  markPaid(yearlyRecord.payment_id);

  const sent = [];
  const fakeBot = {
    telegram: {
      sendMessage: async (id, text) => {
        sent.push({ id, text });
      }
    }
  };
  await paymentService.processPendingPayments(fakeBot);

  const sub3 = await db.getSubscriptionByUserId(user.id);
  check(sub3.plan === 'yearly', 'годовая подписка применилась через cron-обработчик');
  check(
    sent.some(m => /Оплата получена/.test(m.text) && m.id === parseInt(telegramId, 10)),
    'пользователь получил уведомление об оплате'
  );
  check((await db.getPendingPayments()).length === 0, 'очередь pending-платежей пуста');

  // ---- Сценарий 6: отменённый платёж не активирует подписку ----
  console.log('\n[6] Отменённый платёж');
  const replies3 = [];
  const ctx3 = {
    from: { id: parseInt(telegramId, 10) },
    reply: async (text, extra) => replies3.push({ text, extra })
  };
  await paymentService.startSubscriptionPayment(ctx3, monthly);
  const canceledRecord = (await db.getPendingPayments())[0];
  markCanceled(canceledRecord.payment_id);
  const canceled = await paymentService.checkPaymentAndActivate(canceledRecord.payment_id);
  check(!canceled.activated && canceled.status === 'canceled', 'отменённый платёж НЕ активирует подписку');

  await db.close();
  await new Promise(resolve => server.close(resolve));
  if (fs.existsSync(tmpDb)) fs.unlinkSync(tmpDb);

  const failed = checks.filter(c => !c.ok);
  console.log('\n==============================================');
  if (failed.length > 0) {
    console.error(`РЕЗУЛЬТАТ: ПРОВАЛ (${failed.length} из ${checks.length} проверок)`);
    failed.forEach(f => console.error(' -', f.message));
    process.exit(1);
  }
  console.log(`РЕЗУЛЬТАТ: ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (${checks.length}/${checks.length})`);
  console.log('==============================================');
}

main().catch(error => {
  console.error('\nРЕЗУЛЬТАТ: ОШИБКА ТЕСТА —', error);
  process.exit(1);
});
