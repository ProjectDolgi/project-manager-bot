"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.setupSubscriptionCommands = setupSubscriptionCommands;
const telegraf_1 = require("telegraf");
const logger_1 = require("../utils/logger");
function setupSubscriptionCommands(bot, services) {
    const { subscriptionService, paymentService, projectService } = services;
    // Команда /subscribe
    bot.command('subscribe', async (ctx) => {
        try {
            const user = ctx.from;
            if (!user)
                return;
            const dbUser = await projectService.getUserByTelegramId(user.id.toString());
            if (!dbUser) {
                await ctx.reply('❌ Сначала зарегистрируйтесь командой /start');
                return;
            }
            const info = await subscriptionService.getSubscriptionInfo(dbUser.id);
            const message = subscriptionService.formatSubscriptionMessage(info);
            const plans = paymentService.getPlans();
            await ctx.replyWithMarkdown(`${message}\n\nВыберите тариф:`, telegraf_1.Markup.inlineKeyboard([
                [telegraf_1.Markup.button.callback(`💳 ${plans[0].title} — ${plans[0].label}`, 'subscribe_monthly')],
                [telegraf_1.Markup.button.callback(`⭐ ${plans[1].title} — ${plans[1].label}`, 'subscribe_yearly')]
            ]));
        }
        catch (error) {
            logger_1.logger.error('Ошибка в команде /subscribe:', error);
            await ctx.reply('❌ Ошибка при получении информации о подписке.');
        }
    });
    // Команда /subscription — показать статус подписки
    bot.command('subscription', async (ctx) => {
        try {
            const user = ctx.from;
            if (!user)
                return;
            const dbUser = await projectService.getUserByTelegramId(user.id.toString());
            if (!dbUser) {
                await ctx.reply('❌ Сначала зарегистрируйтесь командой /start');
                return;
            }
            const info = await subscriptionService.getSubscriptionInfo(dbUser.id);
            const message = subscriptionService.formatSubscriptionMessage(info);
            await ctx.replyWithMarkdown(message);
        }
        catch (error) {
            logger_1.logger.error('Ошибка в команде /subscription:', error);
            await ctx.reply('❌ Ошибка при получении информации о подписке.');
        }
    });
    // Обработка кнопок выбора тарифа
    bot.action('subscribe_monthly', async (ctx) => {
        await ctx.answerCbQuery();
        const plans = paymentService.getPlans();
        if (paymentService.isYooKassaEnabled()) {
            await paymentService.startSubscriptionPayment(ctx, plans[0]);
        }
        else {
            await paymentService.sendInvoice(bot, ctx, plans[0]);
        }
    });
    bot.action('subscribe_yearly', async (ctx) => {
        await ctx.answerCbQuery();
        const plans = paymentService.getPlans();
        if (paymentService.isYooKassaEnabled()) {
            await paymentService.startSubscriptionPayment(ctx, plans[1]);
        }
        else {
            await paymentService.sendInvoice(bot, ctx, plans[1]);
        }
    });
    // Проверка статуса платежа YooKassa по кнопке
    bot.action(/^check_payment:(.+)$/, async (ctx) => {
        try {
            const paymentId = ctx.match[1];
            await ctx.answerCbQuery('Проверяем статус оплаты…');
            const result = await paymentService.checkPaymentAndActivate(paymentId);
            if (!result.found) {
                await ctx.reply('❌ Платёж не найден. Создайте новый счёт командой /subscribe.');
                return;
            }
            if (result.activated) {
                await ctx.reply(result.alreadyProcessed
                    ? '✅ Этот платёж уже учтён, подписка активна.'
                    : '✅ Оплата прошла успешно! Подписка активирована.\n\nПроверить статус: /subscription');
                return;
            }
            if (result.status === 'canceled') {
                await ctx.reply('❌ Платёж отменён. Вы можете создать новый счёт командой /subscribe.');
                return;
            }
            await ctx.reply(`⏳ ${result.message}`);
        }
        catch (error) {
            logger_1.logger.error('Ошибка при проверке оплаты:', error);
            await ctx.reply('❌ Не удалось проверить оплату. Попробуйте позже.');
        }
    });
    // Обработка предоплаты
    bot.on('pre_checkout_query', async (ctx) => {
        try {
            await ctx.answerPreCheckoutQuery(true);
        }
        catch (error) {
            logger_1.logger.error('Ошибка при обработке pre_checkout_query:', error);
        }
    });
    // Обработка успешной оплаты
    bot.on('successful_payment', async (ctx) => {
        try {
            await paymentService.handleSuccessfulPayment(ctx);
        }
        catch (error) {
            logger_1.logger.error('Ошибка при обработке successful_payment:', error);
        }
    });
}
//# sourceMappingURL=subscription.commands.js.map