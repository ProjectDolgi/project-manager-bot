"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PaymentService = void 0;
const telegraf_1 = require("telegraf");
const crypto_1 = require("crypto");
const config_1 = require("../config/config");
const logger_1 = require("../utils/logger");
const YOOKASSA_API = config_1.config.YOOKASSA_API_URL;
class PaymentService {
    constructor(dbService, subscriptionService) {
        this.dbService = dbService;
        this.subscriptionService = subscriptionService;
        this.yookassaEnabled = Boolean(config_1.config.YOOKASSA_SHOP_ID && config_1.config.YOOKASSA_SECRET_KEY);
        // Безопасная диагностика: показываем shopId и длину ключа, но не сам ключ
        if (this.yookassaEnabled) {
            logger_1.logger.info(`YooKassa: enabled=true, shopId=${config_1.config.YOOKASSA_SHOP_ID}, ` +
                `keyLength=${config_1.config.YOOKASSA_SECRET_KEY.length}, ` +
                `api=${config_1.config.YOOKASSA_API_URL}, returnUrl=${config_1.config.YOOKASSA_RETURN_URL}, ` +
                `savePaymentMethod=${config_1.config.YOOKASSA_SAVE_PAYMENT_METHOD}`);
            if (!/^\d+$/.test(config_1.config.YOOKASSA_SHOP_ID)) {
                logger_1.logger.warn(`YOOKASSA_SHOP_ID должен состоять только из цифр, получено: "${config_1.config.YOOKASSA_SHOP_ID}"`);
            }
            if (!/^(test_|live_)/.test(config_1.config.YOOKASSA_SECRET_KEY)) {
                logger_1.logger.warn(`YOOKASSA_SECRET_KEY должен начинаться с "test_" или "live_" (длина ${config_1.config.YOOKASSA_SECRET_KEY.length})`);
            }
        }
        else {
            logger_1.logger.warn('YooKassa: отключена (не заданы YOOKASSA_SHOP_ID и/или YOOKASSA_SECRET_KEY)');
        }
    }
    isYooKassaEnabled() {
        return this.yookassaEnabled;
    }
    getPlans() {
        return [
            {
                id: 'monthly',
                title: 'Месячная подписка',
                description: 'Доступ ко всем функциям бота на 30 дней',
                price: config_1.config.MONTHLY_PRICE * 100,
                label: `${config_1.config.MONTHLY_PRICE} ₽`
            },
            {
                id: 'yearly',
                title: 'Годовая подписка',
                description: 'Доступ ко всем функциям бота на 365 дней',
                price: config_1.config.YEARLY_PRICE * 100,
                label: `${config_1.config.YEARLY_PRICE} ₽`
            }
        ];
    }
    // ============================================================
    // YooKassa: низкоуровневый HTTP-клиент
    // ============================================================
    getAuthHeader() {
        const auth = Buffer.from(`${config_1.config.YOOKASSA_SHOP_ID}:${config_1.config.YOOKASSA_SECRET_KEY}`).toString('base64');
        return `Basic ${auth}`;
    }
    buildReceipt(amountRub, description) {
        if (!config_1.config.YOOKASSA_SEND_RECEIPT)
            return undefined;
        if (!config_1.config.YOOKASSA_RECEIPT_EMAIL && !config_1.config.YOOKASSA_RECEIPT_PHONE) {
            logger_1.logger.warn('YOOKASSA_SEND_RECEIPT=true, но не задан YOOKASSA_RECEIPT_EMAIL/PHONE — чек не будет отправлен');
            return undefined;
        }
        const item = {
            description: description.slice(0, 128),
            quantity: '1.00',
            amount: { value: amountRub.toFixed(2), currency: 'RUB' },
            vat_code: config_1.config.YOOKASSA_VAT_CODE,
            payment_subject: 'service',
            payment_mode: 'full_payment'
        };
        if (config_1.config.YOOKASSA_AGENT_ID) {
            item.agent_id = config_1.config.YOOKASSA_AGENT_ID;
        }
        const customer = {};
        if (config_1.config.YOOKASSA_RECEIPT_EMAIL)
            customer.email = config_1.config.YOOKASSA_RECEIPT_EMAIL;
        if (config_1.config.YOOKASSA_RECEIPT_PHONE)
            customer.phone = config_1.config.YOOKASSA_RECEIPT_PHONE;
        const receipt = {
            customer,
            items: [item]
        };
        if (config_1.config.YOOKASSA_AGENT_ID) {
            receipt.tax_system_code = config_1.config.YOOKASSA_TAX_SYSTEM_CODE;
        }
        return receipt;
    }
    async yookassaRequest(path, method, body, idempotenceKey) {
        try {
            const headers = {
                Authorization: this.getAuthHeader(),
                'Content-Type': 'application/json'
            };
            if (idempotenceKey) {
                headers['Idempotence-Key'] = idempotenceKey;
            }
            const response = await fetch(`${YOOKASSA_API}${path}`, {
                method,
                headers,
                body: body ? JSON.stringify(body) : undefined
            });
            const text = await response.text();
            if (!response.ok) {
                logger_1.logger.error(`YooKassa ${method} ${path} -> ${response.status}: ${text}`);
                return null;
            }
            return text ? JSON.parse(text) : null;
        }
        catch (error) {
            logger_1.logger.error(`Ошибка запроса к YooKassa ${method} ${path}:`, error);
            return null;
        }
    }
    /**
     * Создаёт платёж в YooKassa.
     * @param amountKopecks сумма в копейках
     * @param options.paymentMethodId — id сохранённого способа оплаты (автопродление)
     * @param options.idempotenceKey — ключ идемпотентности (по умолчанию генерируется)
     * @param options.savePaymentMethod — сохранять ли способ оплаты для автопродления
     */
    async createYooKassaPayment(amountKopecks, description, userId, plan, options = {}) {
        if (!this.yookassaEnabled) {
            logger_1.logger.warn('YooKassa не настроена');
            return null;
        }
        if (typeof userId !== 'number' || userId <= 0) {
            logger_1.logger.error(`Некорректный userId для YooKassa: ${userId}`);
            return null;
        }
        const amountRub = amountKopecks / 100;
        const idempotenceKey = options.idempotenceKey || `sub_${userId}_${plan}_${Date.now()}_${(0, crypto_1.randomUUID)().slice(0, 8)}`;
        const body = {
            amount: {
                value: amountRub.toFixed(2),
                currency: 'RUB'
            },
            capture: true,
            description: description.slice(0, 128),
            metadata: {
                user_id: String(userId),
                plan
            }
        };
        const receipt = this.buildReceipt(amountRub, description);
        if (receipt) {
            body.receipt = receipt;
        }
        if (options.paymentMethodId) {
            body.payment_method_id = options.paymentMethodId;
        }
        else {
            // ВАЖНО: save_payment_method=true требует разрешённых recurring-платежей.
            // У большинства магазинов их нет — YooKassa отвечает 403 forbidden.
            const shouldSave = options.savePaymentMethod ?? config_1.config.YOOKASSA_SAVE_PAYMENT_METHOD;
            if (shouldSave) {
                body.save_payment_method = true;
            }
            body.confirmation = {
                type: 'redirect',
                return_url: config_1.config.YOOKASSA_RETURN_URL
            };
        }
        return this.yookassaRequest('/payments', 'POST', body, idempotenceKey);
    }
    async checkPaymentStatus(paymentId) {
        if (!this.yookassaEnabled)
            return null;
        return this.yookassaRequest(`/payments/${paymentId}`, 'GET');
    }
    // ============================================================
    // Оплата подписки пользователем (redirect на YooKassa)
    // ============================================================
    async startSubscriptionPayment(ctx, plan) {
        try {
            // Без YooKassa оплата недоступна (в командах остаётся legacy-путь Telegram Payments)
            if (!this.yookassaEnabled) {
                await ctx.reply('❌ Онлайн-оплата временно недоступна. Обратитесь к администратору.');
                return;
            }
            const telegramId = ctx.from?.id;
            if (!telegramId) {
                await ctx.reply('❌ Не удалось определить пользователя.');
                return;
            }
            const dbUser = await this.dbService.getUserByTelegramId(telegramId.toString());
            if (!dbUser) {
                await ctx.reply('❌ Сначала зарегистрируйтесь командой /start');
                return;
            }
            const idempotenceKey = `sub_${dbUser.id}_${plan.id}_${Date.now()}_${(0, crypto_1.randomUUID)().slice(0, 8)}`;
            const payment = await this.createYooKassaPayment(plan.price, `${plan.title} — Project Manager Bot`, dbUser.id, plan.id, { idempotenceKey });
            if (!payment || !payment.confirmation?.confirmation_url) {
                logger_1.logger.error(`Не удалось создать платёж YooKassa для user_id=${dbUser.id}, план=${plan.id}`);
                await ctx.reply('❌ Не удалось создать счёт на оплату. Попробуйте ещё раз или обратитесь в поддержку.');
                return;
            }
            await this.dbService.createPaymentRecord({
                paymentId: payment.id,
                idempotenceKey,
                userId: dbUser.id,
                plan: plan.id,
                amount: plan.price,
                status: payment.status,
                confirmationUrl: payment.confirmation.confirmation_url
            });
            const confirmationUrl = payment.confirmation.confirmation_url;
            await ctx.reply(`💳 ${plan.title}\n\n` +
                `Сумма: ${plan.label}\n` +
                `Описание: ${plan.description}\n\n` +
                `Нажмите «Перейти к оплате», чтобы открыть защищённую страницу YooKassa.\n` +
                `После оплаты вернитесь сюда и нажмите «Проверить оплату».\n\n` +
                `🆔 Платёж: ${payment.id}`, telegraf_1.Markup.inlineKeyboard([
                [telegraf_1.Markup.button.url('💳 Перейти к оплате', confirmationUrl)],
                [telegraf_1.Markup.button.callback('✅ Проверить оплату', `check_payment:${payment.id}`)]
            ]));
            logger_1.logger.info(`Создан платёж YooKassa ${payment.id} (${plan.id}, ${plan.label}) для user_id=${dbUser.id}`);
        }
        catch (error) {
            logger_1.logger.error('Ошибка при создании платежа подписки:', error);
            await ctx.reply('❌ Не удалось создать счёт на оплату. Попробуйте позже.');
        }
    }
    /**
     * Проверяет статус платежа и (если он успешен) активирует подписку ровно один раз.
     */
    async checkPaymentAndActivate(paymentId) {
        const record = await this.dbService.getPaymentByPaymentId(paymentId);
        if (!record) {
            return {
                found: false,
                activated: false,
                alreadyProcessed: false,
                status: 'unknown',
                message: 'Платёж не найден.'
            };
        }
        if (record.processed === 1) {
            return {
                found: true,
                activated: true,
                alreadyProcessed: true,
                status: 'succeeded',
                message: 'Оплата уже учтена, подписка активна.'
            };
        }
        const payment = await this.checkPaymentStatus(paymentId);
        if (!payment) {
            return {
                found: true,
                activated: false,
                alreadyProcessed: false,
                status: 'unknown',
                message: 'Не удалось получить статус платежа. Попробуйте позже.'
            };
        }
        // payment_method.id приходит и для одноразовой оплаты. Для автопродления
        // использовать его можно только если YooKassa пометила способ как saved.
        const savedPaymentMethodId = payment.payment_method?.saved === true ? payment.payment_method.id : undefined;
        await this.dbService.updatePaymentStatus(paymentId, payment.status, savedPaymentMethodId);
        if (payment.status !== 'succeeded') {
            return {
                found: true,
                activated: false,
                alreadyProcessed: false,
                status: payment.status,
                message: payment.status === 'canceled'
                    ? 'Платёж отменён.'
                    : 'Оплата ещё не поступила. Если вы только что оплатили, подождите немного и проверьте снова.'
            };
        }
        const claimed = await this.dbService.claimPaymentForProcessing(paymentId);
        if (!claimed) {
            return {
                found: true,
                activated: false,
                alreadyProcessed: false,
                status: 'succeeded',
                message: 'Платёж обрабатывается, подождите несколько секунд.'
            };
        }
        try {
            await this.applyPaidSubscription(record, savedPaymentMethodId);
            await this.dbService.markPaymentProcessed(paymentId, savedPaymentMethodId);
            return {
                found: true,
                activated: true,
                alreadyProcessed: false,
                status: 'succeeded',
                message: 'Оплата прошла успешно, подписка активирована!'
            };
        }
        catch (error) {
            // Освобождаем платёж, чтобы cron/повторная проверка попробовали снова
            await this.dbService.releasePaymentProcessing(paymentId);
            logger_1.logger.error(`Ошибка активации подписки по платежу ${paymentId}:`, error);
            return {
                found: true,
                activated: false,
                alreadyProcessed: false,
                status: 'succeeded',
                message: 'Оплата прошла, но не удалось активировать подписку. Мы повторим попытку автоматически.'
            };
        }
    }
    async applyPaidSubscription(record, paymentMethodId) {
        const info = await this.subscriptionService.getSubscriptionInfo(record.user_id);
        const isPaidActive = info.active &&
            info.subscription !== null &&
            info.subscription.status === 'active' &&
            (info.subscription.plan === 'monthly' || info.subscription.plan === 'yearly');
        if (isPaidActive) {
            await this.subscriptionService.extendSubscription(record.user_id, record.plan);
            if (paymentMethodId) {
                await this.dbService.updatePaymentMethod(record.user_id, paymentMethodId);
            }
            logger_1.logger.info(`Подписка user_id=${record.user_id} продлена на ${record.plan} по платежу ${record.payment_id}`);
        }
        else {
            await this.subscriptionService.activateSubscription(record.user_id, record.plan, paymentMethodId);
            logger_1.logger.info(`Подписка user_id=${record.user_id} активирована (${record.plan}) по платежу ${record.payment_id}`);
        }
        // Если карта не сохраняется (нет recurring), автопродление технически невозможно
        if (!paymentMethodId) {
            await this.dbService.setAutoRenew(record.user_id, false);
        }
    }
    /**
     * Вызывается cron'ом раз в минуту: проверяет все незавершённые платежи
     * и активирует подписки, даже если пользователь закрыл страницу оплаты.
     */
    async processPendingPayments(bot) {
        if (!this.yookassaEnabled)
            return;
        try {
            const pending = await this.dbService.getPendingPayments(50);
            if (pending.length === 0)
                return;
            logger_1.logger.info(`Проверка незавершённых платежей: ${pending.length}`);
            for (const record of pending) {
                try {
                    const result = await this.checkPaymentAndActivate(record.payment_id);
                    if (result.activated && !result.alreadyProcessed && record.telegram_id) {
                        const planText = record.plan === 'yearly' ? 'годовая' : 'месячная';
                        await bot.telegram.sendMessage(parseInt(record.telegram_id, 10), `✅ Оплата получена!\n\nВаша ${planText} подписка активирована.\nСпасибо за поддержку!`);
                    }
                    if (result.status === 'canceled') {
                        logger_1.logger.info(`Платёж ${record.payment_id} отменён, пропускаем`);
                    }
                }
                catch (error) {
                    logger_1.logger.error(`Ошибка обработки платежа ${record.payment_id}:`, error);
                }
            }
        }
        catch (error) {
            logger_1.logger.error('Ошибка при обработке незавершённых платежей:', error);
        }
    }
    // ============================================================
    // Автопродление
    // ============================================================
    async processAutoRenewal(bot) {
        if (!this.yookassaEnabled) {
            logger_1.logger.info('YooKassa не настроена, автопродление невозможно');
            return;
        }
        try {
            const expiring = await this.dbService.getExpiringSubscriptions(24);
            for (const subscription of expiring) {
                const userId = subscription.user_id; // Database ID
                const telegramId = subscription.telegram_id; // Telegram ID для отправки
                if (!subscription.payment_method_id) {
                    await bot.telegram.sendMessage(parseInt(telegramId, 10), '⏰ Ваша подписка скоро закончится. Пожалуйста, продлите её командой /subscribe');
                    continue;
                }
                const plan = subscription.plan;
                if (plan !== 'monthly' && plan !== 'yearly') {
                    continue;
                }
                const price = plan === 'yearly' ? config_1.config.YEARLY_PRICE * 100 : config_1.config.MONTHLY_PRICE * 100;
                const description = `Автопродление ${plan === 'yearly' ? 'годовой' : 'месячной'} подписки`;
                const idempotenceKey = `renew_${userId}_${Date.now()}_${(0, crypto_1.randomUUID)().slice(0, 8)}`;
                const payment = await this.createYooKassaPayment(price, description, userId, plan, {
                    paymentMethodId: subscription.payment_method_id,
                    idempotenceKey
                });
                if (!payment) {
                    await bot.telegram.sendMessage(parseInt(telegramId, 10), '❌ Не удалось выполнить автопродление подписки. Пожалуйста, продлите вручную: /subscribe');
                    continue;
                }
                await this.dbService.createPaymentRecord({
                    paymentId: payment.id,
                    idempotenceKey,
                    userId,
                    plan,
                    amount: price,
                    status: payment.status,
                    confirmationUrl: payment.confirmation?.confirmation_url
                });
                // Даём YooKassa время обработать автоплатёж, затем проверяем
                await new Promise(resolve => setTimeout(resolve, 3000));
                const result = await this.checkPaymentAndActivate(payment.id);
                if (result.activated) {
                    await bot.telegram.sendMessage(parseInt(telegramId, 10), `✅ Подписка успешно продлена (${plan === 'yearly' ? 'годовая' : 'месячная'}).`);
                }
                else {
                    await bot.telegram.sendMessage(parseInt(telegramId, 10), '❌ Автопродление не удалось. Пожалуйста, оплатите вручную: /subscribe');
                }
            }
        }
        catch (error) {
            logger_1.logger.error('Ошибка при автопродлении подписок:', error);
        }
    }
    async processExpiredSubscriptions(bot) {
        try {
            const expired = await this.dbService.getExpiredSubscriptions();
            for (const subscription of expired) {
                const telegramId = subscription.telegram_id;
                await this.subscriptionService.expireSubscription(subscription.user_id);
                await bot.telegram.sendMessage(parseInt(telegramId, 10), '❌ Ваша подписка истекла. Все команды заблокированы. Чтобы продолжить, оформите подписку: /subscribe');
            }
        }
        catch (error) {
            logger_1.logger.error('Ошибка при обработке истёкших подписок:', error);
        }
    }
    // ============================================================
    // Легаси: Telegram Payments (PAYMENT_PROVIDER_TOKEN)
    // ============================================================
    async sendInvoice(bot, ctx, plan) {
        try {
            if (!config_1.config.PAYMENT_PROVIDER_TOKEN) {
                await ctx.reply('❌ Платёжная система не настроена. Обратитесь к администратору.');
                return;
            }
            const userId = ctx.from?.id;
            if (!userId) {
                await ctx.reply('❌ Не удалось определить пользователя.');
                return;
            }
            if (typeof userId !== 'number' || userId <= 0) {
                logger_1.logger.warn(`Некорректный userId: ${userId}`);
                await ctx.reply('❌ Ошибка: недопустимый ID пользователя.');
                return;
            }
            const payload = `sub_${plan.id}_${userId}_${Date.now()}`;
            await bot.telegram.sendInvoice(userId, {
                title: plan.title,
                description: plan.description,
                payload: payload,
                provider_token: config_1.config.PAYMENT_PROVIDER_TOKEN,
                currency: 'RUB',
                prices: [
                    {
                        label: plan.label,
                        amount: plan.price
                    }
                ],
                start_parameter: 'subscribe',
                provider_data: JSON.stringify({
                    save_payment_method: this.yookassaEnabled
                })
            });
        }
        catch (error) {
            logger_1.logger.error('Ошибка при отправке счёта:', error);
            await ctx.reply('❌ Не удалось создать счёт на оплату. Попробуйте позже.');
        }
    }
    async handleSuccessfulPayment(ctx) {
        try {
            const userId = ctx.from?.id;
            if (!userId) {
                logger_1.logger.warn('UserId не определен в handleSuccessfulPayment');
                await ctx.reply('❌ Не удалось определить пользователя.');
                return;
            }
            const message = ctx.message;
            const successfulPayment = message?.successful_payment;
            if (!successfulPayment) {
                logger_1.logger.warn('successfulPayment не найден в сообщении');
                return;
            }
            const payload = successfulPayment.invoice_payload;
            const plan = payload.includes('yearly') ? 'yearly' : 'monthly';
            logger_1.logger.info(`Успешная оплата от пользователя ${userId}, тариф ${plan}`);
            const user = await this.dbService.getUserByTelegramId(userId.toString());
            if (!user) {
                logger_1.logger.error(`Пользователь с telegram_id ${userId} не найден в БД`);
                await ctx.reply('❌ Ошибка: пользователь не найден в базе данных. Пожалуйста, выполните /start');
                return;
            }
            const subscription = await this.dbService.getSubscriptionByUserId(user.id);
            if (subscription && subscription.status === 'active') {
                await this.subscriptionService.extendSubscription(user.id, plan);
            }
            else {
                await this.subscriptionService.activateSubscription(user.id, plan);
            }
            await ctx.reply(`✅ Оплата прошла успешно!\n\nВаша ${plan === 'yearly' ? 'годовая' : 'месячная'} подписка активирована.\nАвтопродление включено.`);
        }
        catch (error) {
            logger_1.logger.error('Ошибка при обработке успешной оплаты:', error);
            await ctx.reply('❌ Оплата прошла, но возникла ошибка при активации подписки. Обратитесь в поддержку.');
        }
    }
}
exports.PaymentService = PaymentService;
//# sourceMappingURL=payment.service.js.map