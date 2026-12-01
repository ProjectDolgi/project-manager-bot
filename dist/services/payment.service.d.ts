import { Telegraf } from 'telegraf';
import { DatabaseService } from './database.service';
import { SubscriptionService } from './subscription.service';
import { BotContext } from '../index';
export interface PaymentPlan {
    id: 'monthly' | 'yearly';
    title: string;
    description: string;
    price: number;
    label: string;
}
export interface YooKassaPayment {
    id: string;
    status: 'pending' | 'waiting_for_capture' | 'succeeded' | 'canceled';
    paid?: boolean;
    confirmation?: {
        type?: string;
        confirmation_url?: string;
    };
    payment_method?: {
        id: string;
        saved: boolean;
        type: string;
        title?: string;
    };
    amount?: {
        value: string;
        currency: string;
    };
    created_at?: string;
    description?: string;
}
export interface PaymentCheckResult {
    found: boolean;
    activated: boolean;
    alreadyProcessed: boolean;
    status: YooKassaPayment['status'] | 'unknown';
    message: string;
}
export declare class PaymentService {
    private dbService;
    private subscriptionService;
    private yookassaEnabled;
    constructor(dbService: DatabaseService, subscriptionService: SubscriptionService);
    isYooKassaEnabled(): boolean;
    getPlans(): PaymentPlan[];
    private getAuthHeader;
    private buildReceipt;
    private yookassaRequest;
    /**
     * Создаёт платёж в YooKassa.
     * @param amountKopecks сумма в копейках
     * @param options.paymentMethodId — id сохранённого способа оплаты (автопродление)
     * @param options.idempotenceKey — ключ идемпотентности (по умолчанию генерируется)
     * @param options.savePaymentMethod — сохранять ли способ оплаты для автопродления
     */
    createYooKassaPayment(amountKopecks: number, description: string, userId: number, plan: 'monthly' | 'yearly', options?: {
        paymentMethodId?: string;
        idempotenceKey?: string;
        savePaymentMethod?: boolean;
    }): Promise<YooKassaPayment | null>;
    checkPaymentStatus(paymentId: string): Promise<YooKassaPayment | null>;
    startSubscriptionPayment(ctx: BotContext, plan: PaymentPlan): Promise<void>;
    /**
     * Проверяет статус платежа и (если он успешен) активирует подписку ровно один раз.
     */
    checkPaymentAndActivate(paymentId: string): Promise<PaymentCheckResult>;
    private applyPaidSubscription;
    /**
     * Вызывается cron'ом раз в минуту: проверяет все незавершённые платежи
     * и активирует подписки, даже если пользователь закрыл страницу оплаты.
     */
    processPendingPayments(bot: Telegraf<BotContext>): Promise<void>;
    processAutoRenewal(bot: Telegraf<BotContext>): Promise<void>;
    processExpiredSubscriptions(bot: Telegraf<BotContext>): Promise<void>;
    sendInvoice(bot: Telegraf<BotContext>, ctx: BotContext, plan: PaymentPlan): Promise<void>;
    handleSuccessfulPayment(ctx: BotContext): Promise<void>;
}
//# sourceMappingURL=payment.service.d.ts.map