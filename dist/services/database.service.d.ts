export interface User {
    id: number;
    telegram_id: string;
    name: string;
    username?: string;
    role: string;
    timezone: string;
    preferences: string;
    created_at: string;
}
export interface Project {
    id: number;
    name: string;
    description: string;
    status: string;
    created_at: string;
}
export interface Sprint {
    id: number;
    project_id: number;
    name: string;
    goal?: string;
    hypothesis?: string;
    target_audience?: string;
    start_date: string;
    end_date: string;
    status: string;
}
export interface Task {
    id: number;
    sprint_id: number;
    assignee_id: number;
    title: string;
    description: string;
    zone: string;
    status: string;
    priority: string;
    estimated_hours: number;
}
export interface DailyStatus {
    id: number;
    user_id: number;
    date: string;
    yesterday: string;
    today: string;
    blockers: string;
    mood_score: number;
}
export interface Subscription {
    id: number;
    user_id: number;
    plan: 'trial' | 'monthly' | 'yearly';
    status: 'trial' | 'active' | 'expired' | 'cancelled';
    start_date: string;
    end_date: string;
    payment_method_id?: string;
    auto_renew: number;
    created_at: string;
    updated_at: string;
}
export interface PaymentRecord {
    id: number;
    payment_id: string;
    idempotence_key: string;
    user_id: number;
    plan: 'monthly' | 'yearly';
    amount: number;
    status: 'pending' | 'waiting_for_capture' | 'succeeded' | 'canceled';
    confirmation_url?: string;
    payment_method_id?: string;
    processed: number;
    processing_started_at?: string | null;
    created_at: string;
    updated_at: string;
    telegram_id?: string;
    name?: string;
}
export declare class DatabaseService {
    private db;
    private dbPath;
    constructor();
    connect(): Promise<void>;
    private initializeTables;
    private runMigrations;
    createUser(telegramId: string, name: string, username?: string, role?: string): Promise<User>;
    getUserByTelegramId(telegramId: string): Promise<User | null>;
    getAllUsers(): Promise<User[]>;
    updateUserRole(telegramId: string, newRole: string): Promise<User | null>;
    /**
     * Полностью удаляет пользователя из команды.
     * Задачи остаются, но без исполнителя; подписка и статусы удаляются.
     * История платежей сохраняется для отчётности.
     */
    deleteUser(userId: number): Promise<void>;
    getSetting(key: string, defaultValue?: string): Promise<string>;
    setSetting(key: string, value: string): Promise<void>;
    createProject(name: string, description: string): Promise<Project>;
    getActiveProjects(): Promise<Project[]>;
    saveDailyStatus(userId: number, yesterday: string, today: string, blockers: string, moodScore?: number): Promise<DailyStatus>;
    getDailyStatusByDate(date: string): Promise<any[]>;
    getSubscriptionByUserId(userId: number): Promise<Subscription | null>;
    createTrialSubscription(userId: number, trialDays: number): Promise<Subscription>;
    activateSubscription(userId: number, plan: 'monthly' | 'yearly', days: number, paymentMethodId?: string): Promise<Subscription>;
    extendSubscription(userId: number, days: number, plan?: 'monthly' | 'yearly'): Promise<Subscription>;
    updateSubscriptionStatus(userId: number, status: 'trial' | 'active' | 'expired' | 'cancelled'): Promise<void>;
    updatePaymentMethod(userId: number, paymentMethodId: string): Promise<void>;
    setAutoRenew(userId: number, autoRenew: boolean): Promise<void>;
    getExpiringSubscriptions(withinHours?: number): Promise<Subscription[]>;
    getExpiredSubscriptions(): Promise<Subscription[]>;
    createPaymentRecord(data: {
        paymentId: string;
        idempotenceKey: string;
        userId: number;
        plan: 'monthly' | 'yearly';
        amount: number;
        status?: string;
        confirmationUrl?: string;
    }): Promise<PaymentRecord>;
    getPaymentByPaymentId(paymentId: string): Promise<PaymentRecord | null>;
    updatePaymentStatus(paymentId: string, status: PaymentRecord['status'], paymentMethodId?: string): Promise<void>;
    /**
     * Атомарно "забирает" платёж в обработку, чтобы cron и кнопка "Проверить оплату"
     * не активировали подписку дважды. Возвращает true, если платёж был захвачен.
     */
    claimPaymentForProcessing(paymentId: string, leaseMinutes?: number): Promise<boolean>;
    releasePaymentProcessing(paymentId: string): Promise<void>;
    markPaymentProcessed(paymentId: string, paymentMethodId?: string): Promise<void>;
    getPendingPayments(limit?: number): Promise<PaymentRecord[]>;
    close(): Promise<void>;
    createSprint(name: string, startDate: Date, endDate: Date): Promise<Sprint>;
    getAllSprints(): Promise<Sprint[]>;
    getCurrentSprint(): Promise<Sprint | null>;
    updateSprintGoal(sprintId: number, goal: string, hypothesis: string, targetAudience: string): Promise<Sprint | null>;
    addSprintTask(sprintId: number, title: string, zone: string): Promise<Task>;
    getSprintTasks(sprintId: number): Promise<Task[]>;
    updateTaskStatus(taskId: number, status: 'pending' | 'in_progress' | 'completed'): Promise<Task | null>;
}
//# sourceMappingURL=database.service.d.ts.map