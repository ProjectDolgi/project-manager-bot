import { DatabaseService, Subscription } from './database.service';
import { config, isAdminTelegramId } from '../config/config';
import { logger } from '../utils/logger';

// Администраторам выдаём длинную подписку, чтобы им не мешал гейт подписки.
const ADMIN_SUBSCRIPTION_DAYS = 3650;

/**
 * SQLite хранит даты в UTC как "YYYY-MM-DD HH:MM:SS".
 * Приводим их к однозначному формату, чтобы не зависеть от таймзоны сервера.
 */
function parseDbDate(value: string): number {
  if (!value) {
    return 0;
  }

  const normalized = value.includes('T') ? value : value.replace(' ', 'T') + 'Z';
  return new Date(normalized).getTime();
}

export class SubscriptionService {
  constructor(private dbService: DatabaseService) {}

  /**
   * Гарантирует, что у администратора есть активная подписка.
   * Возвращает подписку или null, если пользователь ещё не зарегистрирован.
   */
  async ensureAdminSubscription(telegramId: string): Promise<Subscription | null> {
    if (!isAdminTelegramId(telegramId)) {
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

      if (
        existing &&
        existing.status === 'active' &&
        parseDbDate(existing.end_date) > renewThreshold
      ) {
        return existing;
      }

      const subscription = await this.dbService.activateSubscription(
        user.id,
        'yearly',
        ADMIN_SUBSCRIPTION_DAYS
      );
      // Админская подписка выдаётся вручную — автопродление ей не нужно.
      await this.dbService.setAutoRenew(user.id, false);
      const refreshed = await this.dbService.getSubscriptionByUserId(user.id);

      logger.info(
        `Администратору ${telegramId} выдана подписка до ${subscription.end_date}`
      );

      return refreshed || subscription;
    } catch (error) {
      logger.error('Ошибка при выдаче подписки администратору:', error);
      return null;
    }
  }

  /**
   * Выдаёт подписку вручную (админ-команда).
   * Если подписка ещё активна — продлевает её, иначе активирует заново.
   */
  async grantSubscription(
    userId: number,
    plan: 'monthly' | 'yearly',
    days?: number
  ): Promise<Subscription> {
    const duration = days && days > 0 ? days : plan === 'yearly' ? 365 : 30;

    try {
      const existing = await this.dbService.getSubscriptionByUserId(userId);
      const now = Date.now();

      let subscription: Subscription;
      if (existing && parseDbDate(existing.end_date) > now) {
        subscription = await this.dbService.extendSubscription(userId, duration, plan);
      } else {
        subscription = await this.dbService.activateSubscription(userId, plan, duration);
      }

      // Ручная выдача не должна запускать автопродление/списания.
      await this.dbService.setAutoRenew(userId, false);
      const refreshed = await this.dbService.getSubscriptionByUserId(userId);

      logger.info(
        `Подписка user_id=${userId} выдана вручную (${plan}, ${duration} дн.) до ${subscription.end_date}`
      );

      return refreshed || subscription;
    } catch (error) {
      logger.error('Ошибка при ручной выдаче подписки:', error);
      throw error;
    }
  }

  /**
   * Отзывает подписку (админ-команда).
   */
  async revokeSubscription(userId: number): Promise<void> {
    try {
      await this.dbService.updateSubscriptionStatus(userId, 'cancelled');
      await this.dbService.setAutoRenew(userId, false);
      logger.info(`Подписка user_id=${userId} отозвана вручную`);
    } catch (error) {
      logger.error('Ошибка при отзыве подписки:', error);
      throw error;
    }
  }

  async ensureTrialSubscription(userId: number): Promise<Subscription> {
    try {
      const existing = await this.dbService.getSubscriptionByUserId(userId);

      if (existing) {
        return existing;
      }

      return await this.dbService.createTrialSubscription(userId, config.TRIAL_DAYS);
    } catch (error) {
      logger.error('Ошибка при создании пробной подписки:', error);
      throw error;
    }
  }

  async hasActiveSubscription(userId: number): Promise<boolean> {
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
    } catch (error) {
      logger.error('Ошибка при проверке подписки:', error);
      return false;
    }
  }

  async getSubscriptionInfo(userId: number): Promise<{ subscription: Subscription | null; active: boolean; daysLeft: number }> {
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
    } catch (error) {
      logger.error('Ошибка при получении информации о подписке:', error);
      return { subscription: null, active: false, daysLeft: 0 };
    }
  }

  async activateSubscription(
    userId: number,
    plan: 'monthly' | 'yearly',
    paymentMethodId?: string
  ): Promise<Subscription> {
    try {
      const days = plan === 'yearly' ? 365 : 30;
      return await this.dbService.activateSubscription(userId, plan, days, paymentMethodId);
    } catch (error) {
      logger.error('Ошибка при активации подписки:', error);
      throw error;
    }
  }

  async extendSubscription(userId: number, plan: 'monthly' | 'yearly'): Promise<Subscription> {
    try {
      const days = plan === 'yearly' ? 365 : 30;
      return await this.dbService.extendSubscription(userId, days, plan);
    } catch (error) {
      logger.error('Ошибка при продлении подписки:', error);
      throw error;
    }
  }

  async expireSubscription(userId: number): Promise<void> {
    try {
      await this.dbService.updateSubscriptionStatus(userId, 'expired');
    } catch (error) {
      logger.error('Ошибка при деактивации подписки:', error);
      throw error;
    }
  }

  async cancelAutoRenew(userId: number): Promise<void> {
    try {
      await this.dbService.setAutoRenew(userId, false);
    } catch (error) {
      logger.error('Ошибка при отмене автопродления:', error);
      throw error;
    }
  }

  formatSubscriptionMessage(info: { subscription: Subscription | null; active: boolean; daysLeft: number }): string {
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
