"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.setupMiddleware = setupMiddleware;
exports.setUserState = setUserState;
exports.getUserState = getUserState;
exports.clearUserState = clearUserState;
const config_1 = require("../config/config");
const logger_1 = require("../utils/logger");
// Хранилище состояний пользователей
const userStates = new Map();
// Администраторы, которым подписка уже выдана в этом процессе
const ensuredAdmins = new Set();
const ALLOWED_COMMANDS = ['/start', '/subscribe', '/subscription', '/help'];
function setupMiddleware(bot, dbService, subscriptionService) {
    // Middleware для логирования
    bot.use(async (ctx, next) => {
        const start = Date.now();
        const user = ctx.from;
        let messageInfo = 'неизвестный тип';
        if (ctx.message && 'text' in ctx.message) {
            messageInfo = ctx.message.text;
        }
        else if (ctx.callbackQuery && 'data' in ctx.callbackQuery) {
            messageInfo = `callback: ${ctx.callbackQuery.data}`;
        }
        else if (ctx.message && 'voice' in ctx.message) {
            messageInfo = 'голосовое сообщение';
        }
        else if (ctx.message && 'photo' in ctx.message) {
            messageInfo = 'фото';
        }
        logger_1.logger.info(`Получено сообщение от ${user?.first_name} (${user?.id}): ${messageInfo}`);
        await next();
        const ms = Date.now() - start;
        logger_1.logger.info(`Обработано за ${ms}ms`);
    });
    // Middleware для проверки пользователя, подписки и состояний
    bot.use(async (ctx, next) => {
        if (ctx.from) {
            try {
                const telegramId = ctx.from.id.toString();
                const isAdmin = (0, config_1.isAdminTelegramId)(telegramId);
                const user = await dbService.getUserByTelegramId(telegramId);
                ctx.user = user;
                // Администраторам подписка не нужна — выдаём её автоматически
                if (isAdmin && subscriptionService && !ensuredAdmins.has(telegramId)) {
                    const adminSubscription = await subscriptionService.ensureAdminSubscription(telegramId);
                    if (adminSubscription) {
                        ensuredAdmins.add(telegramId);
                    }
                }
                // Проверяем подписку для команд
                if (subscriptionService && user && ctx.message && 'text' in ctx.message) {
                    const text = ctx.message.text;
                    if (text.startsWith('/')) {
                        const command = text.split(' ')[0].toLowerCase();
                        if (!ALLOWED_COMMANDS.includes(command) && !isAdmin) {
                            // ИСПРАВЛЕНИЕ: Проверить что user.id существует и имеет правильный тип
                            if (!user.id || typeof user.id !== 'number') {
                                logger_1.logger.error(`Ошибка: некорректный user.id для пользователя ${ctx.from.id}: ${user.id}`);
                                await ctx.reply('❌ Ошибка при проверке подписки. Попробуйте позже или выполните /start');
                                return;
                            }
                            const hasActive = await subscriptionService.hasActiveSubscription(user.id);
                            if (!hasActive) {
                                await ctx.reply('❌ Доступ заблокирован.\n\nДля использования бота оформите подписку: /subscribe\n\n🎁 Пробный период 1 сутки предоставляется автоматически при регистрации.');
                                return;
                            }
                        }
                    }
                }
                // Получаем состояние пользователя
                const userState = userStates.get(ctx.from.id.toString());
                if (userState) {
                    ctx.userState = userState;
                }
            }
            catch (error) {
                logger_1.logger.error('Ошибка при получении пользователя:', error);
                // Не блокируем пользователя, позволяем продолжить
            }
        }
        await next();
    });
    // Middleware для обработки ошибок
    bot.catch((err, ctx) => {
        logger_1.logger.error('Ошибка в боте:', err);
        try {
            ctx.reply('Произошла ошибка. Попробуйте позже.');
        }
        catch (replyError) {
            logger_1.logger.error('Не удалось отправить сообщение об ошибке:', replyError);
        }
    });
}
// Функции для работы с состояниями пользователей
function setUserState(userId, state) {
    userStates.set(userId, state);
}
function getUserState(userId) {
    return userStates.get(userId);
}
function clearUserState(userId) {
    userStates.delete(userId);
}
//# sourceMappingURL=index.js.map