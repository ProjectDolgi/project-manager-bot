/**
 * Тест админ-подписок и ручной выдачи подписок.
 * Запуск: node scripts/test-admin-subscription.js
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const repo = path.resolve(__dirname, '..');
const tmpDb = path.join(os.tmpdir(), `admin-subscription-test-${Date.now()}.db`);

process.env.DATABASE_PATH = tmpDb;
process.env.ADMIN_TELEGRAM_IDS = '6433905414';
process.env.TRIAL_DAYS = '1';

const { isAdminTelegramId, ADMIN_TELEGRAM_IDS } = require(path.join(repo, 'dist', 'config', 'config.js'));
const { DatabaseService } = require(path.join(repo, 'dist', 'services', 'database.service.js'));
const { SubscriptionService } = require(path.join(repo, 'dist', 'services', 'subscription.service.js'));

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

function parseDbDate(value) {
  if (!value) return NaN;
  return new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z').getTime();
}

function daysFromNow(value) {
  return Math.round((parseDbDate(value) - Date.now()) / (24 * 60 * 60 * 1000));
}

(async () => {
  const db = new DatabaseService();
  await db.connect();
  const subscriptions = new SubscriptionService(db);

  console.log('\n[1] Конфигурация администраторов');
  check(ADMIN_TELEGRAM_IDS.includes('6433905414'), '6433905414 есть в списке админов');
  check(isAdminTelegramId('6433905414'), 'isAdminTelegramId(6433905414) = true');
  check(isAdminTelegramId(6433905414), 'isAdminTelegramId принимает number');
  check(!isAdminTelegramId('111222333'), 'посторонний ID не админ');
  check(!isAdminTelegramId(undefined), 'undefined не админ');

  console.log('\n[2] Автоматическая подписка администратора');
  const admin = await db.createUser('6433905414', 'Admin', 'admin');
  const adminSub = await subscriptions.ensureAdminSubscription('6433905414');

  check(Boolean(adminSub), 'подписка администратора создана');
  check(adminSub.status === 'active', 'статус active');
  check(adminSub.plan === 'yearly', 'тариф yearly');
  check(daysFromNow(adminSub.end_date) > 3600, 'срок больше 3600 дней');
  check(adminSub.auto_renew === 0, 'автопродление выключено');
  check(await subscriptions.hasActiveSubscription(admin.id), 'hasActiveSubscription(admin) = true');

  const adminSubAgain = await subscriptions.ensureAdminSubscription('6433905414');
  check(adminSubAgain.end_date === adminSub.end_date, 'повторный вызов не сбрасывает срок');

  const notAdmin = await subscriptions.ensureAdminSubscription('111222333');
  check(notAdmin === null, 'неадмину автоматическая подписка не выдаётся');

  console.log('\n[3] Обычный пользователь: пробный период');
  const user = await db.createUser('222333444', 'Regular User', 'regular');
  const trial = await subscriptions.ensureTrialSubscription(user.id);
  check(trial.status === 'trial', 'пробная подписка создана');
  check(await subscriptions.hasActiveSubscription(user.id), 'пробная подписка активна');

  console.log('\n[4] Выдача подписки администратором');
  const granted = await subscriptions.grantSubscription(user.id, 'monthly');
  check(granted.status === 'active', 'статус active после выдачи');
  check(granted.plan === 'monthly', 'тариф monthly');
  check(granted.auto_renew === 0, 'ручная выдача не включает автопродление');
  check(daysFromNow(granted.end_date) >= 29, 'срок около 30 дней');

  const grantedAgain = await subscriptions.grantSubscription(user.id, 'monthly');
  const delta = daysFromNow(grantedAgain.end_date) - daysFromNow(granted.end_date);
  check(delta >= 29 && delta <= 31, 'повторная выдача продлевает ещё на ~30 дней');

  const grantedCustom = await subscriptions.grantSubscription(user.id, 'yearly', 10);
  check(grantedCustom.plan === 'yearly', 'тариф обновлён на yearly');
  const customDelta = daysFromNow(grantedCustom.end_date) - daysFromNow(grantedAgain.end_date);
  check(customDelta >= 9 && customDelta <= 11, 'продление на 10 дней из аргумента');

  console.log('\n[5] Отзыв подписки');
  await subscriptions.revokeSubscription(user.id);
  const revoked = await db.getSubscriptionByUserId(user.id);
  check(revoked.status === 'cancelled', 'статус cancelled');
  check(!(await subscriptions.hasActiveSubscription(user.id)), 'hasActiveSubscription = false');

  console.log('\n[6] Повторная выдача после отзыва');
  const regranted = await subscriptions.grantSubscription(user.id, 'monthly');
  check(regranted.status === 'active', 'подписка снова активна');
  check(await subscriptions.hasActiveSubscription(user.id), 'hasActiveSubscription = true');

  console.log('\n[7] Команды администратора /grant, /revoke, /subinfo');
  const { ProjectService } = require(path.join(repo, 'dist', 'services', 'project.service.js'));
  const { setupAdminCommands } = require(path.join(repo, 'dist', 'commands', 'admin.commands.js'));

  const projectService = new ProjectService(db);
  const handlers = {};
  const notifications = [];
  const fakeBot = {
    command(name, handler) {
      handlers[name] = handler;
      return this;
    },
    telegram: {
      sendMessage: async (chatId, text) => {
        notifications.push({ chatId: String(chatId), text });
      }
    }
  };

  setupAdminCommands(fakeBot, {
    dbService: db,
    projectService,
    subscriptionService: subscriptions
  });

  function makeCtx(telegramId, text) {
    const replies = [];
    return {
      from: { id: Number(telegramId), first_name: 'Test' },
      message: { text },
      reply: async (message) => {
        replies.push(String(message));
      },
      replies
    };
  }

  check(typeof handlers.grant === 'function', 'команда /grant зарегистрирована');
  check(typeof handlers.revoke === 'function', 'команда /revoke зарегистрирована');
  check(typeof handlers.subinfo === 'function', 'команда /subinfo зарегистрирована');

  const nonAdminCtx = makeCtx('999888777', '/grant 222333444 monthly');
  await handlers.grant(nonAdminCtx);
  check(
    nonAdminCtx.replies[0].includes('Только администраторы'),
    'неадмин не может выдать подписку'
  );

  const grantCtx = makeCtx('6433905414', '/grant 222333444 monthly');
  await handlers.grant(grantCtx);
  check(grantCtx.replies[0].includes('Подписка выдана'), '/grant отвечает об успехе');
  check(grantCtx.replies[0].includes('ID 222333444'), '/grant показывает получателя');
  check(
    notifications.some(
      (item) => item.chatId === '222333444' && item.text.includes('выдана подписка')
    ),
    'получатель уведомлён о выдаче подписки'
  );

  const subinfoCtx = makeCtx('6433905414', '/subinfo @regular');
  await handlers.subinfo(subinfoCtx);
  check(subinfoCtx.replies[0].includes('Активная подписка'), '/subinfo находит по @username');
  check(subinfoCtx.replies[0].includes('ID 222333444'), '/subinfo показывает ID');

  const revokeCtx = makeCtx('6433905414', '/revoke 222333444');
  await handlers.revoke(revokeCtx);
  check(revokeCtx.replies[0].includes('Подписка отозвана'), '/revoke отзывает подписку');
  check(!(await subscriptions.hasActiveSubscription(user.id)), 'после /revoke подписка неактивна');

  const grantYearlyCtx = makeCtx('6433905414', '/grant @regular yearly 5');
  await handlers.grant(grantYearlyCtx);
  check(grantYearlyCtx.replies[0].includes('Тариф: yearly'), '/grant принимает @username и yearly');
  check(grantYearlyCtx.replies[0].includes('Добавлено дней: 5'), '/grant принимает число дней');

  const badPlanCtx = makeCtx('6433905414', '/grant 222333444 weekly');
  await handlers.grant(badPlanCtx);
  check(badPlanCtx.replies[0].includes('monthly или yearly'), 'неверный тариф отклоняется');

  const unknownCtx = makeCtx('6433905414', '/subinfo 555000111');
  await handlers.subinfo(unknownCtx);
  check(unknownCtx.replies[0].includes('не найден'), 'неизвестный пользователь не найден');

  console.log('\n[8] Middleware: админ обходит проверку подписки');
  const { setupMiddleware } = require(path.join(repo, 'dist', 'middleware', 'index.js'));

  const middlewareHandlers = [];
  const middlewareBot = {
    use(handler) {
      middlewareHandlers.push(handler);
      return this;
    },
    catch() {
      return this;
    }
  };

  setupMiddleware(middlewareBot, db, subscriptions);
  const gate = middlewareHandlers[1];
  check(typeof gate === 'function', 'middleware проверки подписки зарегистрирован');

  await db.createUser('333444555', 'No Subscription', 'nosub');

  const blockedCtx = makeCtx('333444555', '/team');
  let blockedNext = false;
  await gate(blockedCtx, async () => {
    blockedNext = true;
  });
  check(!blockedNext, 'пользователь без подписки не пропускается');
  check(
    blockedCtx.replies[0].includes('Доступ заблокирован'),
    'пользователь без подписки получает отказ'
  );

  const allowedCtx = makeCtx('333444555', '/subscribe');
  let allowedNext = false;
  await gate(allowedCtx, async () => {
    allowedNext = true;
  });
  check(allowedNext, 'команда /subscribe доступна без подписки');

  const adminGateCtx = makeCtx('6433905414', '/team');
  let adminNext = false;
  await gate(adminGateCtx, async () => {
    adminNext = true;
  });
  check(adminNext, 'админ проходит проверку подписки');
  check(
    await subscriptions.hasActiveSubscription(admin.id),
    'у админа активная подписка после middleware'
  );

  await db.close();

  console.log(`\nРезультат: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exitCode = 1;
  }
})().catch(async (error) => {
  console.error('\nFAIL:', error);
  process.exitCode = 1;
}).finally(() => {
  try {
    if (fs.existsSync(tmpDb)) fs.unlinkSync(tmpDb);
  } catch (error) {
    // ignore cleanup errors
  }
});
