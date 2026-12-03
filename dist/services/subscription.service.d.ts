import { DatabaseService, Subscription } from './database.service';
export declare class SubscriptionService {
    private dbService;
    constructor(dbService: DatabaseService);
    /**
     * Гарантирует, что у администратора есть активная подписка.
     * Возвращает подписку или null, если пользователь ещё не зарегистрирован.
     */
    ensureAdminSubscription(telegramId: string): Promise<Subscription | null>;
    /**
     * Выдаёт подписку вручную (админ-команда).
     * Если подписка ещё активна — продлевает её, иначе активирует заново.
     */
    grantSubscription(userId: number, plan: 'monthly' | 'yearly', days?: number): Promise<Subscription>;
    /**
     * Отзывает подписку (админ-команда).
     */
    revokeSubscription(userId: number): Promise<void>;
    ensureTrialSubscription(userId: number): Promise<Subscription>;
    hasActiveSubscription(userId: number): Promise<boolean>;
    getSubscriptionInfo(userId: number): Promise<{
        subscription: Subscription | null;
        active: boolean;
        daysLeft: number;
    }>;
    activateSubscription(userId: number, plan: 'monthly' | 'yearly', paymentMethodId?: string): Promise<Subscription>;
    extendSubscription(userId: number, plan: 'monthly' | 'yearly'): Promise<Subscription>;
    expireSubscription(userId: number): Promise<void>;
    cancelAutoRenew(userId: number): Promise<void>;
    formatSubscriptionMessage(info: {
        subscription: Subscription | null;
        active: boolean;
        daysLeft: number;
    }): string;
}
//# sourceMappingURL=subscription.service.d.ts.map