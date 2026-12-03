"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SubscriptionService = void 0;
const config_1 = require("../config/config");
const logger_1 = require("../utils/logger");
// Администраторам выдаём длинную подписку, чтобы им не мешал гейт подписки.
const ADMIN_SUBSCRIPTION_DAYS = 3650;
/**
 * SQLite хранит даты в UTC как "YYYY-MM-DD HH:MM:SS".
 * Приводим их к однозначному формату, чтобы не зависеть от таймзоны сервера.
 */
function parseDbDate(value) {
    if (!value) {
        return 0;
    }
    const normalized = value.includes('T') ? value : value.replace(' ', 'T') + 'Z';
    return new Date(normalized).getTime();
}
class SubscriptionService {
    constructor(dbService) {
        this.dbService = dbService;
    }
    /**
     * Гарантирует, что у администратора есть активная подписка.
     * Возвращает подписку или null, если пользователь ещё не зарегистрирован.
     */
    async ensureAdminSubscription(telegramId) {
        if (!(0, config_1.isAdminTelegramId)(telegramId)) {
            return null;
        }
        try {
            const user = await this.dbService.getUserByTelegramId(telegramId);
            if (!user) {
                return null;
            }
            const existing = await this.dbService.getSubscriptionByUserId(user.id);
            const now = Date.now();
            const renewThreshold = now + 30 * 24 * 60 * 60 * 1000;
            if (existing &&
                existing.status === 'active' &&
                parseDbDate(existing.end_date) > renewThreshold) {
                return existing;
            }
            const subscription = await this.dbService.activateSubscription(user.id, 'yearly', ADMIN_SUBSCRIPTION_DAYS);
            // Админская подписка выдаётся вручную — автопродление ей не нужно.
            await this.dbService.setAutoRenew(user.id, false);
            const refreshed = await this.dbService.getSubscriptionByUserId(user.id);
            logger_1.logger.info(`Администратору ${telegramId} выдана подписка до ${subscription.end_date}`);
            return refreshed || subscription;
        }
        catch (error) {
            logger_1.logger.error('Ошибка при выдаче подписки администратору:', error);
            return null;
        }
    }
    /**
     * Выдаёт подписку вручную (админ-команда).
     * Если подписка ещё активна — продлевает её, иначе активирует заново.
     */
    async grantSubscription(userId, plan, days) {
        const duration = days && days > 0 ? days : plan === 'yearly' ? 365 : 30;
        try {
            const existing = await this.dbService.getSubscriptionByUserId(userId);
            const now = Date.now();
            let subscription;
            if (existing && parseDbDate(existing.end_date) > now) {
                subscription = await this.dbService.extendSubscription(userId, duration, plan);
            }
            else {
                subscription = await this.dbService.activateSubscription(userId, plan, duration);
            }
            // Ручная выдача не должна запускать автопродление/списания.
            await this.dbService.setAutoRenew(userId, false);
            const refreshed = await this.dbService.getSubscriptionByUserId(userId);
            logger_1.logger.info(`Подписка user_id=${userId} выдана вручную (${plan}, ${duration} дн.) до ${subscription.end_date}`);
            return refreshed || subscription;
        }
        catch (error) {
            logger_1.logger.error('Ошибка при ручной выдаче подписки:', error);
            throw error;
        }
    }
    /**
     * Отзывает подписку (админ-команда).
     */
    async revokeSubscription(userId) {
        try {
            await this.dbService.updateSubscriptionStatus(userId, 'cancelled');
            await this.dbService.setAutoRenew(userId, false);
            logger_1.logger.info(`Подписка user_id=${userId} отозвана вручную`);
        }
        catch (error) {
            logger_1.logger.error('Ошибка при отзыве подписки:', error);
            throw error;
        }
    }
    async ensureTrialSubscription(userId) {
        try {
            const existing = await this.dbService.getSubscriptionByUserId(userId);
            if (existing) {
                return existing;
            }
            return await this.dbService.createTrialSubscription(userId, config_1.config.TRIAL_DAYS);
        }
        catch (error) {
            logger_1.logger.error('Ошибка при создании пробной подписки:', error);
            throw error;
        }
    }
    async hasActiveSubscription(userId) {
        try {
            const subscription = await this.dbService.getSubscriptionByUserId(userId);
            if (!subscription) {
                return false;
            }
            if (subscription.status === 'cancelled') {
                return false;
            }
            const now = new Date();
            const endDate = new Date(subscription.end_date);
            return (subscription.status === 'active' || subscription.status === 'trial') && endDate > now;
        }
        catch (error) {
            logger_1.logger.error('Ошибка при проверке подписки:', error);
            return false;
        }
    }
    async getSubscriptionInfo(userId) {
        try {
            const subscription = await this.dbService.getSubscriptionByUserId(userId);
            if (!subscription) {
                return { subscription: null, active: false, daysLeft: 0 };
            }
            const now = new Date();
            const endDate = new Date(subscription.end_date);
            const diffTime = endDate.getTime() - now.getTime();
            const daysLeft = Math.max(0, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));
            const active = (subscription.status === 'active' || subscription.status === 'trial') && endDate > now;
            return { subscription, active, daysLeft };
        }
        catch (error) {
            logger_1.logger.error('Ошибка при получении информации о подписке:', error);
            return { subscription: null, active: false, daysLeft: 0 };
        }
    }
    async activateSubscription(userId, plan, paymentMethodId) {
        try {
            const days = plan === 'yearly' ? 365 : 30;
            return await this.dbService.activateSubscription(userId, plan, days, paymentMethodId);
        }
        catch (error) {
            logger_1.logger.error('Ошибка при активации подписки:', error);
            throw error;
        }
    }
    async extendSubscription(userId, plan) {
        try {
            const days = plan === 'yearly' ? 365 : 30;
            return await this.dbService.extendSubscription(userId, days, plan);
        }
        catch (error) {
            logger_1.logger.error('Ошибка при продлении подписки:', error);
            throw error;
        }
    }
    async expireSubscription(userId) {
        try {
            await this.dbService.updateSubscriptionStatus(userId, 'expired');
        }
        catch (error) {
            logger_1.logger.error('Ошибка при деактивации подписки:', error);
            throw error;
        }
    }
    async cancelAutoRenew(userId) {
        try {
            await this.dbService.setAutoRenew(userId, false);
        }
        catch (error) {
            logger_1.logger.error('Ошибка при отмене автопродления:', error);
            throw error;
        }
    }
    formatSubscriptionMessage(info) {
        if (!info.subscription) {
            return '❌ У вас нет подписки. Используйте /subscribe для оформления.';
        }
        const statusEmoji = info.active ? '✅' : '❌';
        const statusText = info.subscription.status === 'trial'
            ? '🎁 Пробный период'
            : info.subscription.status === 'active'
                ? '⭐ Активная подписка'
                : '❌ Подписка истекла';
        const planText = info.subscription.plan === 'yearly'
            ? 'Годовая подписка'
            : info.subscription.plan === 'monthly'
                ? 'Месячная подписка'
                : 'Пробный период';
        const autoRenewText = info.subscription.auto_renew
            ? '🔄 Автопродление включено'
            : '🚫 Автопродление отключено';
        return `
${statusText}

📦 Тариф: ${planText}
📅 Осталось дней: ${info.daysLeft}
${statusEmoji} Статус: ${info.active ? 'Активна' : 'Неактивна'}
${autoRenewText}
    `.trim();
    }
}
exports.SubscriptionService = SubscriptionService;
//# sourceMappingURL=subscription.service.js.map