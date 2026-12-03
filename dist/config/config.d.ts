export declare const ADMIN_TELEGRAM_IDS: string[];
/**
 * Проверяет, является ли Telegram ID администратором.
 * Администраторам подписка не нужна, и они могут управлять подписками других.
 */
export declare function isAdminTelegramId(telegramId: string | number | null | undefined): boolean;
export declare const config: {
    BOT_TOKEN: string;
    WEBHOOK_URL: string;
    ADMIN_TELEGRAM_IDS: string[];
    OPENAI_API_KEY: string;
    OPENAI_MODEL: string;
    DATABASE_PATH: string;
    ADMIN_CHAT_ID: string;
    SUMMARY_CHAT_ID: string;
    DAILY_STANDUP_TIME: string;
    TIMEZONE: string;
    JIRA_URL: string;
    JIRA_TOKEN: string;
    GITHUB_TOKEN: string;
    PAYMENT_PROVIDER_TOKEN: string;
    YOOKASSA_SHOP_ID: string;
    YOOKASSA_SECRET_KEY: string;
    YOOKASSA_API_URL: string;
    YOOKASSA_RETURN_URL: string;
    YOOKASSA_AGENT_ID: string;
    YOOKASSA_SEND_RECEIPT: boolean;
    YOOKASSA_RECEIPT_EMAIL: string;
    YOOKASSA_RECEIPT_PHONE: string;
    YOOKASSA_SAVE_PAYMENT_METHOD: boolean;
    YOOKASSA_VAT_CODE: number;
    YOOKASSA_TAX_SYSTEM_CODE: number;
    TRIAL_DAYS: number;
    MONTHLY_PRICE: number;
    YEARLY_PRICE: number;
    NODE_ENV: string;
    PORT: number;
};
//# sourceMappingURL=config.d.ts.map