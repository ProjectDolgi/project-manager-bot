"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.setupCronJobs = setupCronJobs;
const cron = __importStar(require("node-cron"));
const config_1 = require("../config/config");
const logger_1 = require("../utils/logger");
function setupCronJobs(bot, dbService, subscriptionService, paymentService) {
    // Автоматический Daily Standup можно включить/выключить командами /standup_on и /standup_off.
    // Значение хранится в БД, поэтому применяется сразу и переживает перезапуск.
    async function isDailyStandupEnabled() {
        const fallback = config_1.config.DAILY_STANDUP_ENABLED ? 'true' : 'false';
        const value = await dbService.getSetting(config_1.DAILY_STANDUP_SETTING_KEY, fallback);
        return value === 'true';
    }
    // Daily Standup напоминание (каждый день в 14:00)
    cron.schedule('0 14 * * *', async () => {
        try {
            if (!(await isDailyStandupEnabled())) {
                logger_1.logger.info('Автоматический Daily Standup отключён, пропускаем');
                return;
            }
            logger_1.logger.info('Запуск автоматического Daily Standup');
            const users = await dbService.getAllUsers();
            if (users.length === 0) {
                logger_1.logger.info('Нет пользователей для тегирования');
                return;
            }
            // Отправляем напоминание в основной чат (если настроен)
            if (config_1.config.ADMIN_CHAT_ID) {
                // Используем username если есть, иначе имя
                const userTags = users.map(user => {
                    if (user.username) {
                        return `@${user.username}`;
                    }
                    return `@${user.name.replace(/\s+/g, '_')}`;
                }).join(' ');
                const message = `
🌅 <b>Daily Standup</b>

${userTags}

Добрый день, команда! Время для ежедневного стендапа.

Пожалуйста, ответьте на вопросы:
1️⃣ Что вы делали вчера?
2️⃣ Что планируете сегодня?
3️⃣ Есть ли блокеры?

Используйте /standup для участия.
        `;
                await bot.telegram.sendMessage(config_1.config.ADMIN_CHAT_ID, message, { parse_mode: 'HTML' });
                logger_1.logger.info(`✅ Отправлено сообщение с тегами: ${userTags}`);
            }
            else {
                logger_1.logger.warn('⚠️ ADMIN_CHAT_ID не настроен в .env файле');
            }
        }
        catch (error) {
            logger_1.logger.error('Ошибка в cron задаче Daily Standup:', error);
        }
    });
    // Еженедельный отчет (каждую пятницу в 17:00)
    cron.schedule('0 17 * * 5', async () => {
        try {
            logger_1.logger.info('Генерация еженедельного отчета');
            if (!config_1.config.SUMMARY_CHAT_ID) {
                return;
            }
            // Получаем статистику за неделю
            const users = await dbService.getAllUsers();
            const today = new Date();
            const weekAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
            let weeklyReport = '📊 <b>Еженедельный отчет</b>\n\n';
            weeklyReport += `📅 Период: ${weekAgo.toLocaleDateString('ru-RU')} - ${today.toLocaleDateString('ru-RU')}\n`;
            weeklyReport += `👥 Участников в команде: ${users.length}\n\n`;
            // Здесь можно добавить более детальную статистику
            weeklyReport += '<b>Основные достижения недели будут добавлены в следующих версиях</b>\n\n';
            weeklyReport += 'Хорошей работы на следующей неделе! 💪';
            await bot.telegram.sendMessage(config_1.config.SUMMARY_CHAT_ID, weeklyReport, { parse_mode: 'HTML' });
        }
        catch (error) {
            logger_1.logger.error('Ошибка в cron задаче еженедельного отчета:', error);
        }
    });
    // Напоминание о незаполненных статусах (каждый день в 12:00)
    cron.schedule('0 12 * * 1-5', async () => {
        try {
            if (!(await isDailyStandupEnabled())) {
                logger_1.logger.info('Автоматический Daily Standup отключён, напоминание пропускаем');
                return;
            }
            logger_1.logger.info('Проверка незаполненных статусов');
            const users = await dbService.getAllUsers();
            const today = new Date().toISOString().split('T')[0];
            const todayStatuses = await dbService.getDailyStatusByDate(today);
            const usersWithoutStatus = users.filter(user => !todayStatuses.some((status) => status.user_id === user.id));
            if (usersWithoutStatus.length > 0 && config_1.config.ADMIN_CHAT_ID) {
                const userTags = usersWithoutStatus.map(user => `@${user.name.replace(/\s+/g, '_')}`).join(' ');
                const message = `
⏰ <b>Напоминание о Daily Standup</b>

${userTags}

Вы еще не отчитались сегодня. Пожалуйста, заполните свой статус командой /standup

Это поможет команде быть в курсе прогресса! 📈
        `;
                await bot.telegram.sendMessage(config_1.config.ADMIN_CHAT_ID, message, { parse_mode: 'HTML' });
            }
        }
        catch (error) {
            logger_1.logger.error('Ошибка в cron задаче напоминания:', error);
        }
    });
    // Проверка незавершённых платежей YooKassa (каждую минуту)
    cron.schedule('* * * * *', async () => {
        if (!paymentService) {
            return;
        }
        try {
            await paymentService.processPendingPayments(bot);
        }
        catch (error) {
            logger_1.logger.error('Ошибка в cron задаче проверки платежей:', error);
        }
    });
    // Автопродление подписок (каждый день в 10:00)
    cron.schedule('0 10 * * *', async () => {
        try {
            logger_1.logger.info('Проверка подписок для автопродления');
            if (paymentService) {
                await paymentService.processAutoRenewal(bot);
                await paymentService.processExpiredSubscriptions(bot);
            }
        }
        catch (error) {
            logger_1.logger.error('Ошибка в cron задаче автопродления:', error);
        }
    });
    logger_1.logger.info('Cron задачи настроены');
}
//# sourceMappingURL=index.js.map