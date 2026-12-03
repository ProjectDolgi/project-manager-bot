"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.setupSubscriptionMiddleware = setupSubscriptionMiddleware;
const config_1 = require("../config/config");
const logger_1 = require("../utils/logger");
// Легаси-middleware. В src/index.ts используется setupMiddleware из ./index.ts,
// эта версия оставлена для совместимости и не подключается.
const ALLOWED_COMMANDS = ['/start', '/subscribe', '/subscription', '/help'];
function setupSubscriptionMiddleware(bot, subscriptionService) {
    bot.use(async (ctx, next) => {
        try {
            // Проверяем только текстовые сообщения с командами
            if (!ctx.message || !('text' in ctx.message)) {
                return next();
            }
            const text = ctx.message.text;
            const isCommand = text.startsWith('/');
            if (!isCommand) {
                return next();
            }
            // Разрешаем определённые команды всегда
            const command = text.split(' ')[0].toLowerCase();
            if (ALLOWED_COMMANDS.includes(command)) {
                return next();
            }
            const userId = ctx.from?.id;
            if (!userId) {
                return next();
            }
            // Администраторам подписка не нужна
            if ((0, config_1.isAdminTelegramId)(userId)) {
                return next();
            }
            // ВАЖНО: hasActiveSubscription ожидает внутренний id пользователя из БД,
            // а не Telegram ID. Берём его из ctx.user (заполняется в middleware/index.ts).
            const dbUserId = ctx.user?.id;
            if (!dbUserId || typeof dbUserId !== 'number') {
                // Пользователь ещё не зарегистрирован — пропускаем, /start создаст его.
                return next();
            }
            // Проверяем подписку
            const hasActive = await subscriptionService.hasActiveSubscription(dbUserId);
            if (!hasActive) {
                await ctx.reply('❌ Доступ заблокирован.\n\nДля использования бота оформите подписку: /subscribe\n\n🎁 Пробный период 1 сутки предоставляется автоматически при регистрации.');
                return;
            }
            return next();
        }
        catch (error) {
            logger_1.logger.error('Ошибка в middleware подписки:', error);
            return next();
        }
    });
}
//# sourceMappingURL=subscription.middleware.js.map